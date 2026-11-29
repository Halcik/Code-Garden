import anyio
import logging
from fastapi import Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.core.config import get_settings
from app.db.session import get_db
from app.models.user import User
from app.services.execution_limits import ExecutionLimiter
from app.services.execution_context import ExecutionState, execution_state

logger = logging.getLogger(__name__)


def get_execution_limiter(db: Session = Depends(get_db)):
    return ExecutionLimiter(db.get_bind(), get_settings())


def execution_admission(operation):
    async def admission(user: User = Depends(get_current_user), limiter=Depends(get_execution_limiter),
                        db: Session = Depends(get_db)):
        state = ExecutionState()
        context_token = execution_state.set(state)
        try:
            user_id = user.id
            # Authentication has only read so far. Release its pooled connection
            # before opening the limiter transaction, even with a tiny DB pool.
            try:
                await anyio.to_thread.run_sync(db.rollback)
            except SQLAlchemyError:
                raise HTTPException(503, "Execution admission is unavailable.",
                    headers={"Retry-After": "5", "Cache-Control": "no-store"}) from None
            token = await anyio.to_thread.run_sync(limiter.acquire, user_id, operation)
            try:
                yield
            finally:
                # Only uncertain remote work retains the lease. Validation,
                # unavailable languages and terminal errors free their slot.
                if not state.pending_job:
                    with anyio.CancelScope(shield=True):
                        # These handlers commit their writes before returning.
                        # Close final read transactions before acquiring a slot
                        # release connection; never hold two pooled connections.
                        try:
                            await anyio.to_thread.run_sync(db.rollback)
                        except SQLAlchemyError:
                            logger.warning("Execution read transaction cleanup failed.")
                        await anyio.to_thread.run_sync(limiter.release, token)
        finally:
            execution_state.reset(context_token)
    return admission

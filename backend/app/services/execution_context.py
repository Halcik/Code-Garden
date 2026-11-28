"""Per-request transport metadata; admission counters live in PostgreSQL."""
from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class ExecutionState:
    pending_job: bool = False


execution_state: ContextVar[ExecutionState | None] = ContextVar("execution_state", default=None)


def mark_pending_job(pending):
    state = execution_state.get()
    if state is not None:
        state.pending_job = pending

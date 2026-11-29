from datetime import datetime
import keyword
import math
import re
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator, model_validator


class ComparisonOptions(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    absolute_tolerance: float = Field(default=0, ge=0, allow_inf_nan=False)
    relative_tolerance: float = Field(default=0, ge=0, allow_inf_nan=False)


class InputOutputConfig(ComparisonOptions):
    model_config = ConfigDict(extra="forbid", strict=True)
    input_data: str = ""
    expected_output: str
    ignore_case: bool = False
    ignore_whitespace: bool = False


class ContainsConfig(InputOutputConfig):
    expected_output: str = Field(min_length=1)


class RegexConfig(ContainsConfig):
    expected_output: str = Field(min_length=1, max_length=2048)

    @field_validator("expected_output")
    @classmethod
    def valid_pattern(cls, value):
        try:
            re.compile(value)
        except (re.error, RecursionError, OverflowError) as error:
            raise ValueError("Invalid regular expression") from error
        return value


class NumericOutputConfig(InputOutputConfig):
    @model_validator(mode="after")
    def valid_number(self):
        try:
            if not math.isfinite(float(self.expected_output)):
                raise ValueError()
        except ValueError:
            raise ValueError("Expected a finite number") from None
        if self.ignore_case or self.ignore_whitespace:
            raise ValueError("Text options do not apply to numeric output")
        return self


class FunctionConfig(ComparisonOptions):
    model_config = ConfigDict(extra="forbid", strict=True)
    function_name: str = Field(min_length=1)
    arguments: list[JsonValue]
    expected_result: JsonValue = None
    keyword_arguments: dict[str, JsonValue] = Field(default_factory=dict)
    expected_exception: str | None = None
    expected_arguments: list[JsonValue] | None = None
    expected_keyword_arguments: dict[str, JsonValue] | None = None

    @field_validator("function_name")
    @classmethod
    def name_required(cls, value):
        if not value.strip():
            raise ValueError("Function name is required")
        return value.strip()

    @model_validator(mode="after")
    def expectation(self):
        if self.expected_exception is not None:
            if not self.expected_exception.isidentifier() or keyword.iskeyword(self.expected_exception):
                raise ValueError("Expected an exception class name")
            if "expected_result" in self.model_fields_set or self.expected_arguments is not None or self.expected_keyword_arguments is not None:
                raise ValueError("Exception and result/mutation expectations are exclusive")
        elif "expected_result" not in self.model_fields_set and self.expected_arguments is None and self.expected_keyword_arguments is None:
            raise ValueError("Provide a result, exception or argument expectation")
        return self


class ObjectStep(ComparisonOptions):
    kind: Literal["CALL", "ATTRIBUTE"]
    name: str = Field(min_length=1)
    arguments: list[JsonValue] = Field(default_factory=list)
    keyword_arguments: dict[str, JsonValue] = Field(default_factory=dict)
    expected_result: JsonValue = None
    expected_exception: str | None = None

    @model_validator(mode="after")
    def validate_step(self):
        if not self.name.isidentifier() or keyword.iskeyword(self.name):
            raise ValueError("Expected a method or attribute name")
        if self.kind == "ATTRIBUTE":
            if self.arguments or self.keyword_arguments or self.expected_exception is not None:
                raise ValueError("Attribute checks do not accept call options")
            if "expected_result" not in self.model_fields_set:
                raise ValueError("Provide the expected attribute value")
        if self.expected_exception is not None:
            if not self.expected_exception.isidentifier() or keyword.iskeyword(self.expected_exception) or "expected_result" in self.model_fields_set:
                raise ValueError("Invalid exception expectation")
        return self


class ObjectConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    class_name: str = Field(min_length=1)
    arguments: list[JsonValue] = Field(default_factory=list)
    keyword_arguments: dict[str, JsonValue] = Field(default_factory=dict)
    steps: list[ObjectStep] = Field(min_length=1, max_length=50)

    @field_validator("class_name")
    @classmethod
    def valid_class(cls, value):
        if not value.isidentifier() or keyword.iskeyword(value):
            raise ValueError("Expected a class name")
        return value


class StructuralConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    rule_type: Literal["FUNCTION_EXISTS", "CLASS_EXISTS", "CALLS_FUNCTION", "VARIABLE_EXISTS", "VARIABLE_USED", "USES_FOR", "USES_WHILE", "USES_IF", "IMPORTS_MODULE", "METHOD_EXISTS", "USES_ELSE", "USES_ELIF", "USES_TRY_EXCEPT", "USES_INHERITANCE", "USES_LIST_COMPREHENSION", "USES_LAMBDA", "USES_MATCH"]
    expected_value: str | None = None
    class_name: str | None = None
    occurrence: Literal["REQUIRED", "FORBIDDEN"] = "REQUIRED"

    @model_validator(mode="after")
    def check_value(self):
        if self.rule_type in {"FUNCTION_EXISTS", "CLASS_EXISTS", "CALLS_FUNCTION", "VARIABLE_EXISTS", "VARIABLE_USED", "IMPORTS_MODULE", "METHOD_EXISTS", "USES_INHERITANCE"}:
            if not self.expected_value or not self.expected_value.strip():
                raise ValueError("Expected name is required")
            self.expected_value = self.expected_value.strip()
            if self.rule_type in {"VARIABLE_EXISTS", "VARIABLE_USED"}:
                if not self.expected_value.isidentifier() or keyword.iskeyword(self.expected_value):
                    raise ValueError("Expected a Python variable name")
        elif self.expected_value is not None:
            raise ValueError("This rule does not accept an expected value")
        if self.rule_type in {"METHOD_EXISTS", "USES_INHERITANCE"}:
            if not self.class_name or not self.class_name.isidentifier() or keyword.iskeyword(self.class_name):
                raise ValueError("Provide a class name")
        elif self.class_name is not None:
            raise ValueError("This rule does not accept a class name")
        return self


class TaskTestWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str = Field(min_length=1, max_length=200)
    test_type: Literal["INPUT_OUTPUT", "OUTPUT_CONTAINS", "OUTPUT_REGEX", "OUTPUT_NUMBER", "FUNCTION", "STRUCTURAL", "OBJECT"]
    config: dict[str, JsonValue]
    is_hidden: bool = False

    @field_validator("name")
    @classmethod
    def check_name(cls, value):
        if not value.strip():
            raise ValueError("Name is required")
        return value.strip()

    @model_validator(mode="after")
    def validate_config(self):
        schema = {"INPUT_OUTPUT": InputOutputConfig, "OUTPUT_CONTAINS": ContainsConfig,
                  "OUTPUT_REGEX": RegexConfig, "OUTPUT_NUMBER": NumericOutputConfig,
                  "FUNCTION": FunctionConfig, "STRUCTURAL": StructuralConfig, "OBJECT": ObjectConfig}[self.test_type]
        validated = schema.model_validate(self.config)
        # Preserve old JSON shapes; opt-in fields must not alter legacy snapshots.
        self.config = validated.model_dump(exclude_unset=True)
        if self.test_type.startswith("OUTPUT_") or self.test_type == "INPUT_OUTPUT":
            self.config.setdefault("input_data", "")
        if self.test_type == "STRUCTURAL":
            self.config.setdefault("expected_value", None)
        return self


class TaskTestPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str | None = None
    test_type: Literal["INPUT_OUTPUT", "OUTPUT_CONTAINS", "OUTPUT_REGEX", "OUTPUT_NUMBER", "FUNCTION", "STRUCTURAL", "OBJECT"] | None = None
    config: dict[str, JsonValue] | None = None
    is_hidden: bool | None = None

    @model_validator(mode="after")
    def check_patch(self):
        if not self.model_fields_set or any(getattr(self, key) is None for key in self.model_fields_set):
            raise ValueError("Provide non-null fields")
        return self


class TaskTestResponse(TaskTestWrite):
    model_config = ConfigDict(from_attributes=True)
    id: int
    task_id: int
    position: int
    created_at: datetime
    updated_at: datetime


class TaskTestReorder(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    test_ids: list[int]

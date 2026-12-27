import pytest
from pydantic import BaseModel
from pydantic import ValidationError

from agent.common.tool_errors import FAILURE_IS_NOT_A_FACT
from agent.common.tool_errors import render_error_detail
from agent.common.tool_errors import render_tool_error


class _TwoFields(BaseModel):
    document: str
    clause: str


def _two_field_error() -> ValidationError:
    with pytest.raises(ValidationError) as caught:
        _TwoFields.model_validate({"clause": 3})
    return caught.value


class TestAValidationFailureReadsAsClauses:
    def test_each_rejected_field_gets_its_own_clause(self):
        rendered = render_tool_error(_two_field_error())

        assert rendered.startswith("Error: the call was rejected. ")
        assert "document: Field required" in rendered
        assert "clause: Input should be a valid string" in rendered
        assert rendered.endswith("Fix the arguments and call again.")

    def test_a_short_rejected_value_is_echoed_back(self):
        assert "(got 3)" in render_tool_error(_two_field_error())

    def test_no_link_survives_the_rendering(self):
        rendered = render_tool_error(_two_field_error())

        assert "http" not in rendered
        assert "pydantic.dev" not in rendered

    def test_the_wrapped_validation_error_reads_the_same(self):

        class _Wrapper(Exception):
            def __init__(self, source: ValidationError) -> None:
                super().__init__(str(source))
                self.source = source

        assert render_tool_error(_Wrapper(_two_field_error())) == render_tool_error(_two_field_error())


class TestAnyOtherFailureIsItsOwnMessage:
    def test_the_type_and_the_message_are_both_there(self):
        assert render_tool_error(ValueError("kein Dokument dieses Namens")) == (
            f"Error: ValueError: kein Dokument dieses Namens. {FAILURE_IS_NOT_A_FACT}"
        )

    def test_a_failure_tells_the_model_it_is_no_fact_for_the_reader(self):
        rendered = render_tool_error(RuntimeError("BFF 503"))
        assert "says nothing about the work" in rendered and "what could not be done or checked" in rendered

    def test_only_a_lookup_is_sent_another_way(self):
        rendered = render_tool_error(RuntimeError("BFF 503"))

        assert "If you were looking something up, you may get it another way" in rendered
        assert "do not do it again by another route" in rendered
        assert "Never repeat this text, a tool name, an id or an address" in rendered

    def test_it_asks_nothing_of_the_model_that_the_model_does_not_do(self):
        assert "confidence" not in render_tool_error(RuntimeError("BFF 503"))

    def test_a_pydantic_link_in_the_message_is_dropped(self):
        exc = RuntimeError(
            "store rejected the filter\nFor further information visit https://errors.pydantic.dev/2.13/v/missing"
        )

        rendered = render_tool_error(exc)

        assert rendered == f"Error: RuntimeError: store rejected the filter. {FAILURE_IS_NOT_A_FACT}"
        assert "pydantic.dev" not in rendered


class TestTheDetailIsReusableWithoutTheFraming:
    def test_the_detail_carries_the_clauses_alone(self):
        detail = render_error_detail(_two_field_error())

        assert detail.startswith("document: Field required")
        assert "Fix the arguments" not in detail
        assert "http" not in detail


class TestTheDetailCarriesNoSecretAndStaysShort:
    def test_a_signed_url_and_a_key_are_redacted(self):
        exc = RuntimeError(
            "GET https://files.example/x.pdf?X-Amz-Signature=abc123 failed with Bearer eyJhbGciOi.payload "
            "and sk-or-v1-0123456789abcdef0123"
        )
        detail = render_error_detail(exc)

        assert "abc123" not in detail and "eyJhbGciOi" not in detail and "0123456789abcdef" not in detail
        assert detail.startswith("RuntimeError: GET <presigned-url-redacted> failed")

    def test_a_long_message_is_cut(self):
        detail = render_error_detail(ValueError("x" * 5_000))

        assert len(detail) < 450 and detail.endswith("…")

    def test_an_empty_message_reads_as_the_class_alone(self):
        assert render_error_detail(TimeoutError()) == "TimeoutError"

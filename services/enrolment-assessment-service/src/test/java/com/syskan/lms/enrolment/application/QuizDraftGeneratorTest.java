package com.syskan.lms.enrolment.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.syskan.lms.enrolment.common.BadRequestException;
import java.util.List;
import java.util.stream.Stream;
import io.github.resilience4j.bulkhead.Bulkhead;
import io.github.resilience4j.bulkhead.BulkheadConfig;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import tools.jackson.databind.json.JsonMapper;

class QuizDraftGeneratorTest {
    private static final String VALID = """
            {"prompt":"What was taught?","options":["One","Two","Three","Four"],"correctIndex":0}
            """;
    private final ChatModel model = mock(ChatModel.class);
    private final QuizDraftGenerator generator = new QuizDraftGenerator(
            model, JsonMapper.builder().build(), Bulkhead.of("testQuizModel", BulkheadConfig.ofDefaults()));

    @Test
    void convertsModelOutputIntoReviewableDrafts() {
        respond("[" + VALID + "]");
        var drafts = generator.generate("Read the lesson", 1);
        assertThat(drafts).containsExactly(new QuizDraftGenerator.Draft("What was taught?",
                List.of("One", "Two", "Three", "Four"), 0));
    }

    @Test
    void rejectsInvalidInputBeforeCallingTheModel() {
        assertThatThrownBy(() -> generator.generate(null, 1)).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> generator.generate(" ", 1)).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> generator.generate("X".repeat(8_001), 1)).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> generator.generate("Lesson", 0)).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> generator.generate("Lesson", 11)).isInstanceOf(BadRequestException.class);
        verifyNoInteractions(model);
    }

    @ParameterizedTest
    @MethodSource("invalidReplies")
    void rejectsInvalidModelOutput(String response, int count) {
        respond(response);
        assertThatThrownBy(() -> generator.generate("Lesson", count))
                .isInstanceOf(QuizDraftUnavailableException.class);
    }

    @Test
    void mapsProviderFailureToServiceUnavailable() {
        when(model.call(any(Prompt.class))).thenThrow(new IllegalStateException("Provider error"));
        assertThatThrownBy(() -> generator.generate("Lesson", 1))
                .isInstanceOf(QuizDraftUnavailableException.class);
    }

    private void respond(String response) {
        AssistantMessage output = mock(AssistantMessage.class);
        when(output.getText()).thenReturn(response);
        when(model.call(any(Prompt.class))).thenReturn(new ChatResponse(List.of(new Generation(output))));
    }

    private static Stream<Arguments> invalidReplies() {
        return Stream.of(
                Arguments.of(null, 1), Arguments.of("x".repeat(32_001), 1),
                Arguments.of(wrap(VALID) + " {}", 1),
                Arguments.of(wrap(VALID.replace(":0", ":0.5")), 1),
                Arguments.of(wrap(VALID.replace(":0", ":\"0\"")), 1),
                Arguments.of("not json", 1), Arguments.of("null", 1), Arguments.of("[]", 1),
                Arguments.of("[null]", 1), Arguments.of("[" + VALID + "," + VALID + "]", 2),
                Arguments.of(wrap(VALID.replace("\"What was taught?\"", "null")), 1),
                Arguments.of(wrap(VALID.replace("What was taught?", " ")), 1),
                Arguments.of(wrap(VALID.replace("What was taught?", "x".repeat(501))), 1),
                Arguments.of(wrap(VALID.replace("[\"One\",\"Two\",\"Three\",\"Four\"]", "null")), 1),
                Arguments.of(wrap(VALID.replace(",\"Four\"", "")), 1),
                Arguments.of(wrap(VALID.replace("Four", "one")), 1),
                Arguments.of(wrap(VALID.replace("Four", " ")), 1),
                Arguments.of(wrap(VALID.replace(":0", ":null")), 1),
                Arguments.of(wrap(VALID.replace(":0", ":-1")), 1),
                Arguments.of(wrap(VALID.replace(":0", ":4")), 1));
    }

    private static String wrap(String value) {
        return "[" + value + "]";
    }
}

import { MessageCircleQuestionIcon } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import {
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import type { ToolPart } from './tool-step';

// The harness's askUserQuestions tool: the same shape for every agent.
// Claude Code's own AskUserQuestion is translated to it by the harness.

type Question = {
  id: string;
  question: string;
  header?: string;
  options?: {
    id: string;
    label: string;
    description?: string;
  }[];
  allowMultiple?: boolean;
  allowFreeForm?: boolean | { secret: boolean };
};

type QuestionsInput = { allowPartialAnswers: boolean; questions: Question[] };

type Answer = { optionIds: string[]; freeform?: string };

export type QuestionsOutput =
  | {
      action: 'answered' | 'partially-answered';
      answers: Record<string, Answer>;
    }
  | { action: 'declined' | 'cancelled' };

/**
 * The agent's questions, inline in its reply. The turn is paused until they
 * are answered; `onAnswer` is only set while they can be.
 */
export function QuestionCard({
  part,
  onAnswer,
}: {
  part: ToolPart;
  onAnswer?: (output: QuestionsOutput) => void;
}) {
  const input = part.input as QuestionsInput | undefined;
  if (!input?.questions?.length) return null; // still streaming in
  if (part.state === 'output-available') {
    return <Answered input={input} output={part.output as QuestionsOutput} />;
  }
  if (part.state === 'output-error') {
    return (
      <TraceLine status="error">
        <TraceTitle>{part.errorText}</TraceTitle>
      </TraceLine>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onAnswer?.(readAnswers(new FormData(event.currentTarget), input));
  };

  return (
    <fieldset
      disabled={!onAnswer}
      className="rounded-xl border p-4 disabled:opacity-60"
    >
      <Questionnaire
        defaultItem={input.questions[0].id}
        items={input.questions.map((question) => ({
          name: question.id,
          required: !input.allowPartialAnswers,
          choices: question.options?.map((option) => ({ value: option.id })),
        }))}
        onSubmit={submit}
      >
        {input.questions.length > 1 && <QuestionnaireProgress />}
        {input.questions.map((question) => (
          <QuestionnaireItem
            key={question.id}
            name={question.id}
            multiple={question.allowMultiple}
            required={!input.allowPartialAnswers}
          >
            <QuestionnaireTitle>
              {question.header && (
                <span className="block text-xs text-muted-foreground">
                  {question.header}
                </span>
              )}
              {question.question}
            </QuestionnaireTitle>
            <QuestionnaireChoices>
              {question.options?.map((option) => (
                <QuestionnaireChoice key={option.id} value={option.id}>
                  <span className="font-medium">{option.label}</span>
                  {option.description && (
                    <QuestionnaireChoiceDescription>
                      {option.description}
                    </QuestionnaireChoiceDescription>
                  )}
                </QuestionnaireChoice>
              ))}
              {(question.allowFreeForm || !question.options?.length) && (
                <QuestionnaireInput
                  type={isSecret(question) ? 'password' : 'text'}
                  placeholder="Something else…"
                  aria-label="Your own answer"
                />
              )}
            </QuestionnaireChoices>
            <QuestionnaireError />
          </QuestionnaireItem>
        ))}
        <QuestionnaireActions>
          <QuestionnairePrevious />
          <QuestionnaireSkip />
          <QuestionnaireNext />
          <QuestionnaireSubmit>Send answers</QuestionnaireSubmit>
        </QuestionnaireActions>
      </Questionnaire>
    </fieldset>
  );
}

/**
 * The form's answers in the tool's output shape. A chosen option submits its
 * id under the question's name; the free-text field submits what was typed.
 */
function readAnswers(data: FormData, input: QuestionsInput): QuestionsOutput {
  const answers: Record<string, Answer> = {};
  for (const question of input.questions) {
    const optionIds = new Set(question.options?.map((option) => option.id));
    const values = data
      .getAll(question.id)
      .map((value) => String(value).trim())
      .filter(Boolean);
    const chosen = values.filter((value) => optionIds.has(value));
    const freeform = values.find((value) => !optionIds.has(value));
    if (chosen.length > 0 || freeform) {
      answers[question.id] = {
        optionIds: chosen,
        ...(freeform ? { freeform } : {}),
      };
    }
  }
  const count = Object.keys(answers).length;
  if (count === 0) return { action: 'declined' };
  return {
    action:
      count === input.questions.length ? 'answered' : 'partially-answered',
    answers,
  };
}

/** After answering: each question with its answer, in one line. */
function Answered({
  input,
  output,
}: {
  input: QuestionsInput;
  output: QuestionsOutput;
}) {
  // Declined or cancelled: no answers at all.
  if (!('answers' in output)) {
    return (
      <TraceLine>
        <TraceIcon>
          <MessageCircleQuestionIcon />
        </TraceIcon>
        <TraceTitle>You skipped the agent's questions</TraceTitle>
      </TraceLine>
    );
  }
  const { answers } = output;
  return (
    <div className="flex flex-col gap-2">
      {input.questions.map((question) => {
        const answer = answers[question.id];
        const text =
          answer?.freeform !== undefined
            ? isSecret(question)
              ? '••••••'
              : answer.freeform
            : answer?.optionIds
                .map(
                  (id) =>
                    question.options?.find((option) => option.id === id)
                      ?.label ?? id,
                )
                .join(', ');
        return (
          <TraceLine key={question.id}>
            <TraceIcon>
              <MessageCircleQuestionIcon />
            </TraceIcon>
            <TraceTitle>{question.question}</TraceTitle>
            <TraceDescription>{text || 'skipped'}</TraceDescription>
          </TraceLine>
        );
      })}
    </div>
  );
}

function isSecret(question: Question): boolean {
  return (
    typeof question.allowFreeForm === 'object' && question.allowFreeForm.secret
  );
}

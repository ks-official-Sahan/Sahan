import { Field } from "@/components/admin/ui/ActionForm";

/** Question and answer of a Draft answer, shared by the new and review pages. */
export default function DraftAnswerFields({ question, answer }: { question?: string; answer?: string }) {
  return (
    <>
      <Field label="Question" name="question" multiline required maxLength={2000} defaultValue={question} hint="5-2000 characters" />
      <Field
        label="Answer"
        name="answer"
        multiline
        maxLength={5000}
        defaultValue={answer}
        hint="Up to 5000 characters. You can save a draft without an answer, but not approve it."
      />
    </>
  );
}

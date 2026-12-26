import { tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import type { ChatSearchCount } from "@/lib/data/chat";

const SEARCH_TEXT: Record<string, string> = { voyage: "Voyage", text: "Text search" };

/** Which search found the Knowledge for the chatbot's replies, and why Voyage was skipped (#172). */
export default function ChatSearches({ counts, period }: { counts: readonly ChatSearchCount[]; period: number }) {
  return (
    <section aria-labelledby="chat-searches-title" className="space-y-3">
      <h2 id="chat-searches-title" className="text-lg font-semibold tracking-tight">
        Chatbot search
      </h2>
      {counts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No chatbot replies with a search in the last {period} days.</p>
      ) : (
        <div className={tableFrameClass}>
          <table className={tableClass}>
            <caption className="sr-only">Which search answered, last {period} days</caption>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th scope="col" className={thClass}>Search that answered</th>
                <th scope="col" className={thClass}>Why Voyage was skipped</th>
                <th scope="col" className={`${thClass} text-right`}>Replies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {counts.map(({ search, searchNote, replies }) => (
                <tr key={`${search}:${searchNote}`}>
                  <th scope="row" className={`${tdClass} text-left text-sm font-semibold`}>{SEARCH_TEXT[search] ?? search}</th>
                  <td className={`${tdClass} text-sm`}>{searchNote ?? <span className="text-muted-foreground">{search === "voyage" ? "Not skipped" : "Not recorded"}</span>}</td>
                  <td className={`${tdClass} text-right text-sm tabular-nums`}>{replies}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

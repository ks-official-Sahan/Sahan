import { cardClass } from "@/components/admin/ui/styles";
import { voyagePreparation, type VoyageWaiting } from "@/lib/chatbot/voyage/prepare";

const NEXT = "The next daily check continues.";

const WAITING: Record<VoyageWaiting, string> = {
  no_key: "Voyage is optional and has no key. The chatbot uses text search.",
  not_allowed: "Voyage is off until a developer allows it. The chatbot uses text search.",
  unreadable: "The saved AI configuration could not be read, so nothing is sent to Voyage.",
  not_started: "New or changed parts wait for the next daily check.",
  limit_reached: `Voyage's strict limit has no room for more. ${NEXT}`,
  rate_limited: `Voyage asked for fewer requests. ${NEXT}`,
  rejected: "Voyage refused its key or some of the parts. Check the key first; text search still finds the parts that wait.",
  timed_out: `Voyage took too long to answer. ${NEXT}`,
  failed: `The last request to Voyage failed. ${NEXT}`,
  bad_reply: `Voyage's last reply was not complete. ${NEXT}`,
};

/** How much of the Knowledge is ready for search by meaning, and why the rest waits (#171). */
export default async function VoyagePreparation() {
  const { ready, total, waiting } = await voyagePreparation();
  return (
    <section aria-labelledby="voyage-preparation" className={`${cardClass} space-y-2`}>
      <h2 id="voyage-preparation" className="text-base font-semibold">
        Search by meaning
      </h2>
      <p className="text-sm">
        {ready} of {total} Knowledge parts are ready.
      </p>
      {waiting ? <p className="text-sm text-muted-foreground">{WAITING[waiting]}</p> : null}
    </section>
  );
}

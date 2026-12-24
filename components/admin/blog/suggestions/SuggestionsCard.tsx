"use client";

import { type ReactNode, useRef, useState } from "react";

import { buttonVariants } from "@/components/admin/ui/styles";
import type { LinkSuggestion } from "@/lib/blog/suggestions/links";
import { bodyImages, linkPhrase, setImageAlt, type BodyImage } from "@sahan-sac/blog-kit/suggestion-html";

import SidebarCard from "../SidebarCard";
import { useSuggestion } from "./use-suggestion";

// Titles, links to our own pages and image descriptions, suggested by the AI.
// Nothing changes until the writer accepts one suggestion, and each is
// accepted on its own. A change to the body goes through the editor's value,
// so its Undo button takes it back in one step.

interface Cover {
  mediaId: string | null;
  src: string;
  alt: string;
}

/** A described image: the featured image has no place in the body. */
type Described = { image: BodyImage | null; src: string; oldAlt: string; alt: string };

const rowClass = "flex flex-col gap-2 rounded-md border border-border p-3 s640:flex-row s640:items-center s640:justify-between";

function Section({ title, hint, error, status, children }: { title: string; hint: string; error: string | null; status: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function Choices({ accept, acceptName, onAccept, onDismiss, dismissName }: { accept: string; acceptName: string; onAccept: () => void; onDismiss: () => void; dismissName: string }) {
  return (
    <span className="flex shrink-0 gap-2">
      <button type="button" className={buttonVariants.small} aria-label={acceptName} onClick={onAccept}>
        {accept}
      </button>
      <button type="button" className={buttonVariants.small} aria-label={dismissName} onClick={onDismiss}>
        Dismiss
      </button>
    </span>
  );
}

export default function SuggestionsCard({
  postId,
  title,
  onTitleChange,
  content,
  onContentChange,
  cover,
  onCoverAltChange,
  canDescribeImages,
}: {
  postId?: string;
  title: string;
  onTitleChange: (title: string) => void;
  content: string;
  onContentChange: (html: string) => void;
  cover: Cover | null;
  onCoverAltChange: (alt: string) => void;
  canDescribeImages: boolean;
}) {
  return (
    <SidebarCard title="Suggestions" defaultOpen={false}>
      <div className="space-y-5">
        <Titles postId={postId} title={title} content={content} onTitleChange={onTitleChange} />
        <Links postId={postId} title={title} content={content} onContentChange={onContentChange} />
        <Images postId={postId} title={title} content={content} onContentChange={onContentChange} cover={cover} onCoverAltChange={onCoverAltChange} available={canDescribeImages} />
      </div>
    </SidebarCard>
  );
}

function Titles({ postId, title, content, onTitleChange }: { postId?: string; title: string; content: string; onTitleChange: (title: string) => void }) {
  const { busy, error, run } = useSuggestion<{ titles: string[] }>("titles");
  const [titles, setTitles] = useState<string[]>([]);
  const [previous, setPrevious] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const button = useRef<HTMLButtonElement>(null);

  async function suggest() {
    setStatus("");
    const data = await run({ postId, title, html: content });
    if (!data) return;
    setTitles(data.titles);
    setStatus(`${data.titles.length} titles suggested.`);
  }

  function remove(value: string) {
    setTitles((current) => current.filter((each) => each !== value));
    button.current?.focus();
  }

  return (
    <Section title="Titles" hint="Several titles for what the post says now." error={error} status={status}>
      <button ref={button} type="button" className={buttonVariants.small} disabled={!busy && !content.trim()} onClick={suggest}>
        {busy ? "Cancel title suggestions" : "Suggest titles"}
      </button>
      {titles.length ? (
        <ul className="space-y-2">
          {titles.map((value) => (
            <li key={value} className={rowClass}>
              <span className="min-w-0 break-words text-sm">{value}</span>
              <Choices
                accept="Use"
                acceptName={`Use title: ${value}`}
                dismissName={`Dismiss title: ${value}`}
                onAccept={() => {
                  setPrevious(title);
                  onTitleChange(value);
                  setStatus("Title changed.");
                  remove(value);
                }}
                onDismiss={() => remove(value)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {previous !== null ? (
        <button
          type="button"
          className={buttonVariants.small}
          onClick={() => {
            onTitleChange(previous);
            setPrevious(null);
            setStatus("The earlier title is back.");
            button.current?.focus();
          }}
        >
          Undo title change
        </button>
      ) : null}
    </Section>
  );
}

function Links({ postId, title, content, onContentChange }: { postId?: string; title: string; content: string; onContentChange: (html: string) => void }) {
  const { busy, error, run } = useSuggestion<{ links: LinkSuggestion[] }>("links");
  const [links, setLinks] = useState<LinkSuggestion[]>([]);
  const [status, setStatus] = useState("");
  const button = useRef<HTMLButtonElement>(null);

  async function suggest() {
    setStatus("");
    const data = await run({ postId, title, html: content });
    if (!data) return;
    setLinks(data.links);
    setStatus(data.links.length ? `${data.links.length} ${data.links.length === 1 ? "link" : "links"} suggested.` : "No published post or Work fits this text.");
  }

  function remove(id: string) {
    setLinks((current) => current.filter((link) => link.id !== id));
    button.current?.focus();
  }

  function accept(link: LinkSuggestion) {
    const next = linkPhrase(content, link.phrase, link.href);
    if (next === null) setStatus("That text has changed, so the link was not added.");
    else {
      onContentChange(next);
      setStatus(`Link to ${link.title} added. Undo in the editor takes it back.`);
    }
    remove(link.id);
  }

  return (
    <Section title="Internal links" hint="Links to our own published posts and Works, found by searching them." error={error} status={status}>
      <button ref={button} type="button" className={buttonVariants.small} disabled={!busy && !content.trim()} onClick={suggest}>
        {busy ? "Cancel link suggestions" : "Suggest links"}
      </button>
      {links.length ? (
        <ul className="space-y-2">
          {links.map((link) => (
            <li key={link.id} className={rowClass}>
              <span className="min-w-0 break-words text-sm">
                Link <strong className="font-semibold">“{link.phrase}”</strong> to {link.title}
                <span className="mt-0.5 block break-all text-xs text-muted-foreground">
                  {link.kind === "post" ? "Post" : "Work"}: {link.href}
                </span>
              </span>
              <Choices accept="Add link" acceptName={`Add link to ${link.title}`} dismissName={`Dismiss link to ${link.title}`} onAccept={() => accept(link)} onDismiss={() => remove(link.id)} />
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

function Images({
  postId,
  title,
  content,
  onContentChange,
  cover,
  onCoverAltChange,
  available,
}: {
  postId?: string;
  title: string;
  content: string;
  onContentChange: (html: string) => void;
  cover: Cover | null;
  onCoverAltChange: (alt: string) => void;
  available: boolean;
}) {
  const { busy, error, run } = useSuggestion<{ alt: string }>("image");
  const [asked, setAsked] = useState<string | null>(null);
  const [described, setDescribed] = useState<Described | null>(null);
  const [status, setStatus] = useState("");
  const list = useRef<HTMLUListElement>(null);

  const images = [
    ...(cover ? [{ key: "cover", name: "Featured image", image: null, mediaId: cover.mediaId, src: cover.src, alt: cover.alt.trim() }] : []),
    ...bodyImages(content).map((image) => ({ key: `body-${image.index}`, name: `Image ${image.index + 1}`, image, mediaId: image.mediaId, src: image.src, alt: image.alt })),
  ];

  async function describe(item: (typeof images)[number]) {
    setStatus("");
    if (!busy) {
      setAsked(item.key);
      setDescribed(null);
    }
    const data = await run({ postId, title, src: item.src, ...(item.mediaId ? { mediaId: item.mediaId } : {}) });
    if (!data) return;
    setDescribed({ image: item.image, src: item.src, oldAlt: item.alt, alt: data.alt });
    setStatus(`Description suggested for ${item.name.toLowerCase()}.`);
  }

  function close() {
    setDescribed(null);
    list.current?.focus();
  }

  function accept(result: Described) {
    // Checked against the image as it is now: a description written meanwhile is never overwritten.
    if (result.image) {
      const next = setImageAlt(content, result.image, result.alt);
      if (next !== null) onContentChange(next);
      setStatus(next === null ? "That image or its description has changed, so nothing was replaced." : "Description added. Undo in the editor takes it back.");
    } else if (cover && cover.src === result.src && cover.alt.trim() === result.oldAlt) {
      onCoverAltChange(result.alt);
      setStatus("Description added to the featured image.");
    } else {
      setStatus("That image or its description has changed, so nothing was replaced.");
    }
    close();
  }

  const hint = available ? "Describe images for people who cannot see them. An image without a description is left out of the published post." : "Not available: no AI provider that accepts images is switched on for the blog.";

  return (
    <Section title="Image descriptions" hint={hint} error={error} status={status}>
      {available && images.length === 0 ? <p className="text-sm text-muted-foreground">The post has no images yet.</p> : null}
      {available && images.length ? (
        <ul ref={list} tabIndex={-1} aria-label="Images in this post" className="space-y-2 focus-visible:outline-none">
          {images.map((item) => {
            const running = busy && asked === item.key;
            const result = described && asked === item.key && described.src === item.src ? described : null;
            return (
              <li key={item.key} className="space-y-3 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small admin thumbnail of any library address */}
                  <img src={item.src} alt="" loading="lazy" className="size-12 shrink-0 rounded-md border border-border object-cover" />
                  <p className="min-w-0 flex-1 break-words text-sm">
                    <span className="font-medium">{item.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{item.alt || "No description"}</span>
                  </p>
                  <button
                    type="button"
                    className={buttonVariants.small}
                    disabled={busy && !running}
                    aria-label={running ? `Cancel description for ${item.name.toLowerCase()}` : `${item.alt ? "Suggest another description" : "Suggest description"} for ${item.name.toLowerCase()}`}
                    onClick={() => describe(item)}
                  >
                    {running ? "Cancel" : item.alt ? "Suggest another description" : "Suggest description"}
                  </button>
                </div>
                {result ? (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="break-words text-sm">{result.alt}</p>
                    {result.oldAlt ? <p className="break-words text-xs text-warning">This replaces the present description: “{result.oldAlt}”</p> : null}
                    <Choices
                      accept={result.oldAlt ? "Replace description" : "Use description"}
                      acceptName={`${result.oldAlt ? "Replace description" : "Use description"} for ${item.name.toLowerCase()}`}
                      dismissName={`Dismiss description for ${item.name.toLowerCase()}`}
                      onAccept={() => accept(result)}
                      onDismiss={close}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Section>
  );
}

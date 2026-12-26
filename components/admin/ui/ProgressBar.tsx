/** Done out of total as a thin bar. Decoration only: the words beside it say the same. */
export default function ProgressBar({ done, total, className = "" }: { done: number; total: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`h-1.5 overflow-hidden rounded-full bg-muted ${className}`}>
      <div className="h-full rounded-full bg-foreground" style={{ width: `${total > 0 ? Math.min(100, (done / total) * 100) : 0}%` }} />
    </div>
  );
}

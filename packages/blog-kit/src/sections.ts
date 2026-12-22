/** A section of the Outline, in order, with the heading its text has in the post body; null before it is written. */
export interface PlacedSection {
  id: string;
  writtenAs: string | null;
}

/** Corso's mark: a white peak on a indigo rounded square. Its own colours are the brand's logo plate (DESIGN.md §3),
 * the same on every skin. Decoration: the words beside it say the name. */
export function CorsoMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" className={className} aria-hidden="true" data-corso-mark="">
      <rect width="30" height="30" rx="6.5" fill="#3B4FD2" />
      <path d="M9 20 13.5 12l3 5 1.8-3L21 20H9Z" fill="white" />
    </svg>
  );
}

/** Corso's mark: a house with its light on and someone looking out, on an indigo square. Its own colours are the brand's
 * logo plate (DESIGN.md §3), the same on every skin, and the app icon (build/icon.svg) is the same drawing. Decoration:
 * the words beside it say the name. */
export function CorsoMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 824 824" className={className} aria-hidden="true" data-corso-mark="">
      <rect width="824" height="824" rx="185" fill="#3B4FD2" />
      <g transform="translate(97 85) scale(6.3)">
        <path d="M24 84h16v6.5a8 8 0 0 1-16 0ZM60 84h16v6.5a8 8 0 0 1-16 0Z" fill="#D8D4C8" />
        <path d="M50 4.5c2.6 0 4.6 1 6.6 2.6l31 25.4c3.4 2.8 5.4 6 5.4 10.6V80c0 6.4-4.6 11-11 11H18c-6.4 0-11-4.6-11-11V43.1c0-4.6 2-7.8 5.4-10.6l31-25.4c2-1.6 4-2.6 6.6-2.6Z" fill="#FBFAF6" />
        <path d="M25 67V49.5C25 40 31 34 40.5 34h19C69 34 75 40 75 49.5V67Z" fill="#FFC95C" />
        <ellipse cx="38.5" cy="57" rx="5" ry="6.8" fill="#1F1E1C" />
        <ellipse cx="61.5" cy="57" rx="5" ry="6.8" fill="#1F1E1C" />
        <circle cx="40.2" cy="54.6" r="1.7" fill="white" />
        <circle cx="63.2" cy="54.6" r="1.7" fill="white" />
        <rect x="16.5" y="67" width="67" height="8" rx="4" fill="#E9E5DA" />
      </g>
    </svg>
  );
}

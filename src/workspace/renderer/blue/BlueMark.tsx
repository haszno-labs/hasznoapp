/** BLUE's own mark: a letter B made of panels, the lead on the left and its team beside it. The same drawing as assets/blue.svg. */
export function BlueMark({ className, working }: { className?: string; working?: boolean }) {
  const team = working ? 'motion-safe:animate-pulse' : undefined
  return <svg aria-hidden viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className={className}>
    <rect x="3" y="3" width="6" height="18" rx="1.5" fill="currentColor" />
    <path d="M13 3h3.5a3.5 3.5 0 0 1 0 7H13z" className={team} />
    <path d="M13 14h4.5a3.5 3.5 0 0 1 0 7H13z" className={team} />
  </svg>
}

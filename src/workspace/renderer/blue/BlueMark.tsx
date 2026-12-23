import { useId } from 'react'

/** BLUE's own mark: a letter b cut like the Haszno h, with a blue ribbon. The same drawing as assets/blue.svg; the dark part takes the text colour. */
export function BlueMark({ className }: { className?: string }) {
  const id = useId()
  return <svg aria-hidden viewBox="106 104 301 301" width="24" height="24" fill="none" className={className}>
    <defs>
      <linearGradient id={`${id}g`} x1="150" y1="370" x2="340" y2="200" gradientUnits="userSpaceOnUse"><stop stopColor="#1d4ed8" /><stop offset=".5" stopColor="#2f7df6" /><stop offset="1" stopColor="#38d6f5" /></linearGradient>
      <clipPath id={`${id}c`}><path d="M134 100h260v310H134z" /></clipPath>
    </defs>
    <path d="M134 114h36a35 35 0 0 1 35 35v43l-71 71z" fill="currentColor" />
    <path d="M344 290a70 70 0 0 1-140 0" stroke="currentColor" strokeWidth="70" />
    <path d="M114 351 224.5 240.5A70 70 0 0 1 344 290" stroke={`url(#${id}g)`} strokeWidth="70" clipPath={`url(#${id}c)`} />
  </svg>
}

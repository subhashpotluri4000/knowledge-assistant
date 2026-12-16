// The Archive wordmark: a card-catalogue drawer front (label holder + brass pull). Decorative only.
export default function Mark({ className = 'mark' }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="28" height="24" rx="2.5" fill="#FFFCF5" stroke="#C9A25A" strokeWidth="2" />
      <rect x="9" y="9" width="14" height="6" rx="1" fill="none" stroke="#8C6A2F" strokeWidth="1.6" />
      <line x1="11.5" y1="12" x2="20.5" y2="12" stroke="#2E7268" strokeWidth="1.4" />
      <path d="M11 21.5c0-2 10-2 10 0" fill="none" stroke="#8C6A2F" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

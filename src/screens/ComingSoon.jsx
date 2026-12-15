export default function ComingSoon({ title, phase, line }) {
  return (
    <section>
      <h1 className="page-title">{title}</h1>
      <div className="empty">
        <p><strong>Coming in {phase}.</strong></p>
        <p>{line}</p>
      </div>
    </section>
  )
}

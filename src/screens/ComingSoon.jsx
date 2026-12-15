export default function ComingSoon({ scene, title, phase, line }) {
  return (
    <section className="scene">
      <p className="slate">Scene {scene} · {phase}</p>
      <h1 className="scene-title">{title}</h1>
      <div className="empty-card">
        <p className="empty-kicker">Not shot yet</p>
        <p>{line}</p>
      </div>
    </section>
  )
}

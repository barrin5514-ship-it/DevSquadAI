import {useState} from 'react';

const checks = [
  'React + TypeScript + Vite build',
  'Approved bedroom artwork supplied locally',
  'Responsive layout and visible keyboard focus',
  'No external runtime requests',
  'Full portfolio intentionally not built yet',
];

export default function App() {
  const [ready, setReady] = useState(false);
  return (
    <main className="shell">
      <header>
        <p className="eyebrow">Dev Squad · Portfolio readiness</p>
        <h1>One approved room. A production toolchain.</h1>
        <p className="lede">
          This shell proves the React, TypeScript and Vite workflow and the approved artwork handoff.
          It is deliberately not the finished portfolio.
        </p>
      </header>
      <section className="room" aria-label="Approved bedroom artwork">
        <img src="/bedroom-reference.png" alt="Approved bedroom: warm sunset loft with bed, desk, shelves and skyline" />
        <div className="room-copy">
          <p className="label">Approved reference</p>
          <h2>Sunset loft bedroom</h2>
          <p>Warm wood, navy textiles, amber practical lights, a large angular skyline window and a desk as the focal workstation.</p>
          <button type="button" onClick={() => setReady(value => !value)} aria-pressed={ready}>
            {ready ? 'Design reference acknowledged' : 'Acknowledge design reference'}
          </button>
        </div>
      </section>
      <section className="checks" aria-labelledby="checks-title">
        <p className="label">Readiness checks</p>
        <h2 id="checks-title">Toolchain gate</h2>
        <ul>
          {checks.map(check => <li key={check}>{check}</li>)}
        </ul>
      </section>
      <footer>
        <span>Dev Squad AI</span>
        <span>Local-first · no model calls in this shell</span>
      </footer>
    </main>
  );
}

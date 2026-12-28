'use client';

import Link from 'next/link';

const sections = [
  { title: 'Discoveries', description: 'Review incoming intelligence collected from registered sources.', href: '/admin/intelligence/sources', action: 'Open discovery controls' },
  { title: 'Sources', description: 'Register, enable, pause and manage trusted feeds and websites.', href: '/admin/intelligence/sources', action: 'Manage sources' },
  { title: 'Review queue', description: 'Human review of AI-classified discoveries will be available here.', href: null, action: 'Coming soon' },
  { title: 'Run history', description: 'Inspect discovery and AI-processing runs, including errors and counts.', href: null, action: 'Coming soon' },
];

export default function IntelligenceDeskPage() {
  return (
    <main className="min-h-screen bg-white px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm font-medium uppercase tracking-wide text-gray-500">Campus Radar</p>
        <h1 className="mt-2 text-3xl font-bold text-black">Intelligence Desk</h1>
        <p className="mt-2 max-w-3xl text-gray-600">A dedicated workspace for discovering, structuring and reviewing campus intelligence, national education developments and opportunities.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {sections.map(section => (
            <section key={section.title} className="rounded-xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold">{section.title}</h2>
              <p className="mt-2 min-h-12 text-sm leading-6 text-gray-600">{section.description}</p>
              {section.href ? (
                <Link href={section.href} className="mt-5 inline-flex rounded-lg bg-black px-4 py-2.5 text-sm font-semibold text-white">{section.action}</Link>
              ) : (
                <span className="mt-5 inline-flex rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-500">{section.action}</span>
              )}
            </section>
          ))}
        </div>
        <div className="mt-8 rounded-xl bg-gray-50 p-5">
          <h2 className="font-semibold">Editorial safeguard</h2>
          <p className="mt-2 text-sm leading-6 text-gray-600">AI classifications remain private, pending human review and unverified. The Intelligence Desk does not publish discoveries automatically.</p>
        </div>
      </div>
    </main>
  );
}

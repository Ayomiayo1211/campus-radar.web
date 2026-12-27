'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const links = [
  { label: 'Overview', href: '/admin' },
  { label: 'Spotlight', href: '/admin/spotlight' },
  { label: 'Stories', href: '/admin/stories' },
  { label: 'The Radar', href: '/admin/radar' },
  { label: 'Media', href: '/admin/media' },
  { label: 'Resources', href: '/admin/newsroom/resources' },
  { label: 'Opportunities', href: '/admin/opportunities' },
  { label: 'Intelligence Sources', href: '/admin/intelligence/sources' },
  { label: 'Submissions', href: '/admin/submissions' },
  { label: 'Applications', href: '/admin/applications' },
  { label: 'Users', href: '/admin/users' },
];

type SessionResponse = { user?: { role?: string } };

export default function AdminNav() {
  const pathname = usePathname();
  const [role, setRole] = useState('');

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(response => response.json() as Promise<SessionResponse>)
      .then(session => setRole(session.user?.role ?? ''))
      .catch(() => setRole(''));
  }, []);

  return (
    <nav className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-6xl gap-6 overflow-x-auto px-6">
        {links.filter(link =>
          (link.href !== '/admin/spotlight' || ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'].includes(role)) &&
          (link.href !== '/admin/opportunities' || ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'].includes(role)) &&
          (link.href !== '/admin/intelligence/sources' || ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'].includes(role)) &&
          (link.href !== '/admin/applications' || ['SUPER_ADMIN', 'SENIOR_EDITOR', 'EDITOR'].includes(role)) &&
          (link.href !== '/admin/users' || role === 'SUPER_ADMIN')
        ).map(link => {
          const active = pathname === link.href || (link.href !== '/admin' && pathname.startsWith(link.href));
          return <Link key={link.href} href={link.href} className={`whitespace-nowrap border-b-2 py-4 text-sm font-medium ${active ? 'border-black text-black' : 'border-transparent text-gray-500 hover:text-black'}`}>{link.label}</Link>;
        })}
      </div>
    </nav>
  );
}

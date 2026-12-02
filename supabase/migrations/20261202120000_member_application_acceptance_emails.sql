alter table public.member_applications
  add column if not exists acceptance_email_status text not null default 'NOT_SENT'
    check (acceptance_email_status in ('NOT_SENT', 'SENDING', 'SENT', 'FAILED')),
  add column if not exists acceptance_email_sent_at timestamptz,
  add column if not exists acceptance_email_error text;

create index if not exists member_applications_acceptance_email_status_idx
  on public.member_applications (acceptance_email_status, status);

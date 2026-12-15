const SUPPORT_DOCUMENTS = [
  {
    id: 'doc-1-sla-policy',
    title: 'Ticket Priority & SLA Policy',
    content: [
      'Critical priority tickets (production outages or payment failures) have a 1-hour first response SLA and a 4-hour resolution SLA.',
      'High priority tickets have a 4-hour first response SLA and a 24-hour resolution SLA. Medium priority tickets have a 24-hour SLA, and Low priority tickets have a 72-hour SLA.',
    ],
  },
  {
    id: 'doc-2-assignment-rules',
    title: 'Agent Assignment & Escalation Rules',
    content: [
      'Agents claim open tickets atomically using optimistic version locking so two agents cannot claim the same ticket. Each agent may hold at most 5 active critical tickets at once.',
      'If a ticket reaches 80% of its SLA window without resolution, the SLA worker automatically escalates the ticket to #oncall-lead.',
    ],
  },
  {
    id: 'doc-3-shift-handoff',
    title: 'Shift Handoff & Reassignment',
    content: [
      'Unassigned open tickets older than 15 minutes are automatically routed to the backup triage queue.',
      'In-progress critical tickets require an explicit handoff note summarizing root cause before reassignment during shift changes.',
    ],
  },
  {
    id: 'doc-4-refund-limits',
    title: 'Support Credit & Refund Thresholds',
    content: [
      'Tier 1 support agents may approve SLA-breach goodwill credits up to $25 per ticket. Tier 2 agents may approve up to $100, and amounts above $100 require manager sign-off.',
    ],
  },
];

module.exports = { SUPPORT_DOCUMENTS };

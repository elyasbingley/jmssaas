export const TRIGGER_GROUPS: { title: string; keys: string[] }[] = [
  {
    title: "Quote Follow-ups",
    keys: ["quote_sent", "quote_stage_1", "quote_stage_2", "quote_expiring_soon", "quote_expired"],
  },
  {
    title: "Invoice Reminders",
    keys: [
      "invoice_sent",
      "invoice_pre_due",
      "invoice_due_today",
      "invoice_overdue_1",
      "invoice_overdue_14",
      "invoice_payment_received",
    ],
  },
  {
    title: "Field Alerts",
    keys: ["job_on_the_way", "job_prep_checklist", "job_completion_summary", "job_review_request"],
  },
  {
    title: "Retention",
    keys: ["maintenance_reminder", "dormant_client_reengagement"],
  },
  {
    title: "Real Estate & Strata",
    keys: ["job_nte_variation_request"],
  },
];

export const TRIGGER_LABELS: Record<string, string> = {
  quote_sent: "Quote delivery",
  quote_stage_1: "First follow-up",
  quote_stage_2: "Second follow-up",
  quote_expiring_soon: "Expiring soon",
  quote_expired: "Expired",
  invoice_sent: "Invoice delivery",
  invoice_pre_due: "Reminder before due",
  invoice_due_today: "Due today",
  invoice_overdue_1: "Overdue reminder",
  invoice_overdue_14: "Seriously overdue",
  invoice_payment_received: "Payment receipt",
  job_on_the_way: "On The Way",
  job_prep_checklist: "Prep your site",
  job_completion_summary: "Job complete",
  job_review_request: "Review request",
  maintenance_reminder: "Maintenance reminder",
  dormant_client_reengagement: "Dormant client re-engagement",
  job_nte_variation_request: "NTE variation request",
};


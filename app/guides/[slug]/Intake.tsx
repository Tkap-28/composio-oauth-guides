import Link from "next/link";
import { AUDIENCE_LABELS, DEADLINE_LABELS, intakeToQuery, LAUNCH_USERS_LABELS } from "@/lib/intake";
import type { Guide, Intake as IntakeT } from "@/lib/schema";

type Option = { value: string; label: string };

/**
 * The quick questions. Each answer is a plain link that changes one value in
 * the URL, so the page works without JavaScript and a shared link keeps the
 * same answers.
 */
export function Intake({ guide, intake }: { guide: Guide; intake: IntakeT }) {
  const q = intakeToQuery(intake);
  const href = (key: string, value: string) =>
    `/guides/${guide.slug}?${new URLSearchParams({ ...q, [key]: value }).toString()}`;

  const rows: { key: string; question: string; current: string; options: Option[] }[] = [
    {
      key: "use",
      question: "What does your agent need to do?",
      current: q.use,
      options: guide.paths.map((p) => ({ value: p.id, label: p.label })),
    },
    {
      key: "audience",
      question: "Who will connect their account?",
      current: q.audience,
      options: Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      key: "users",
      question: "How many users at launch?",
      current: q.users,
      options: Object.entries(LAUNCH_USERS_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      key: "deadline",
      question: "When do you need to launch?",
      current: q.deadline,
      options: Object.entries(DEADLINE_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      key: "company",
      question: "Do you have a registered company?",
      current: q.company,
      options: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
    {
      key: "brand",
      question: "Must users see your own brand on the consent screen?",
      current: q.brand,
      options: [
        { value: "no", label: "No, Composio's name is fine" },
        { value: "yes", label: "Yes, my own brand" },
      ],
    },
  ];

  return (
    <div className="space-y-4">
      {rows.map((row) => (
        <fieldset key={row.key}>
          <legend className="text-sm font-medium">{row.question}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {row.options.map((o) => {
              const on = o.value === row.current;
              return (
                <Link
                  key={o.value}
                  href={href(row.key, o.value)}
                  scroll={false}
                  replace
                  prefetch={true}
                  aria-current={on ? "true" : undefined}
                  className={
                    on
                      ? "rounded-full border border-zinc-900 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-500"
                  }
                >
                  {o.label}
                </Link>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

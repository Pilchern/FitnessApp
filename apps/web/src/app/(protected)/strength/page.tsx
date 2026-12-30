import { StrengthScreen } from "@/features/strength/components/strength-screen";

type StrengthPageProps = {
  searchParams?: Promise<{
    edit?: string;
    error?: string;
    /** Make up a missed program lift: its session id and scheduled date. */
    makeup?: string;
    /** Log an arms block: its session id and scheduled date. */
    block?: string;
    date?: string;
  }>;
};

export default async function StrengthPage({
  searchParams,
}: StrengthPageProps) {
  const params = (await searchParams) ?? {};

  const date =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null;
  const makeUp =
    params.makeup && date ? { sessionId: params.makeup, date } : null;
  const block = params.block && date ? { sessionId: params.block, date } : null;

  return (
    <StrengthScreen
      editSessionId={params.edit}
      error={params.error}
      makeUp={makeUp}
      block={block}
    />
  );
}

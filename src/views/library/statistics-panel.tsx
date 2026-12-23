import { Component, lazy, Suspense, type ReactNode } from "react";
import { useT } from "@/lib/i18n";

const StatisticsTab = lazy(async () => ({
  default: (await import("./statistics-tab")).StatisticsTab,
}));
class StatisticsBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
export function StatisticsPanel({ active }: { active: boolean }) {
  const t = useT();
  return (
    <StatisticsBoundary fallback={<p role="alert">{t("Failed to load")}</p>}>
      <Suspense fallback={<p role="status">{t("Loading")}</p>}>
        <StatisticsTab active={active} />
      </Suspense>
    </StatisticsBoundary>
  );
}

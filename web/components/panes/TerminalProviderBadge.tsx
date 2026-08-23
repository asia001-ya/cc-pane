import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { activeTerminalLeaf } from "@/lib/paneSessions";
import type { Tab } from "@/types";
import type { Density } from "./tabBarDensity";

const BADGE_DENSITY: Record<Density, string> = {
  normal: "h-4 max-w-[88px] px-1.5 text-[9px]",
  compact: "h-3.5 max-w-[68px] px-1 text-[8px]",
  dense: "h-3 max-w-[48px] px-1 text-[8px]",
};

interface TerminalProviderBadgeProps {
  tab: Tab;
  density: Density;
}

export default function TerminalProviderBadge({ tab, density }: TerminalProviderBadgeProps) {
  const { t } = useTranslation("panes");
  const leaf = activeTerminalLeaf(tab);
  if (leaf?.providerResolutionKnown !== true) return null;

  const providerName = leaf.resolvedProviderName?.trim();
  const providerId = leaf.resolvedProviderId?.trim();
  if (!providerName && providerId) return null;

  const label = providerName || t("terminalProviderSystemDefault");
  const tooltip = providerName
    ? t("terminalProviderTooltip", { provider: providerName })
    : t("terminalProviderSystemDefaultTooltip");

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-testid={`terminal-provider-badge-${tab.id}`}
          className={`inline-flex shrink-0 items-center rounded-[3px] border border-[var(--app-border)] bg-[var(--app-hover)] font-medium leading-none text-[var(--app-text-secondary)] ${BADGE_DENSITY[density]}`}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <span className="truncate">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={5}>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

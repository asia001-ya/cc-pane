import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SegmentedTabs } from "@/components/ui/segmented";
import ProviderToolSelect from "./ProviderToolTabs";
import type { KnownCliTool } from "@/types/terminal";

export type ProviderTopView = "profiles" | "providers";

interface Props {
  topView: ProviderTopView;
  onTopViewChange: (view: ProviderTopView) => void;
  activeTab: KnownCliTool;
  onTabChange: (tab: KnownCliTool) => void;
  /** 当前子页语义下的 chips 计数（凭证页=provider 数，运行配置页=profile 数） */
  counts: Record<string, number>;
  /** 页面级动作槽（凭证页放「新增供应商」）——必须常驻，不得依赖列表是否为空 */
  actions?: ReactNode;
  compact?: boolean;
  showTopViewTabs?: boolean;
}

/**
 * Provider 设置页统一 header：子页切换留在左侧，CLI 和页面动作收在右侧。
 */
export default function ProviderPagesHeader({
  topView,
  onTopViewChange,
  activeTab,
  onTabChange,
  counts,
  actions,
  compact,
  showTopViewTabs = true,
}: Props) {
  const { t } = useTranslation("settings");

  return (
    <div
      className={`flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 ${compact ? "py-2.5" : "px-6 py-3"}`}
    >
      {showTopViewTabs && (
        <SegmentedTabs
          aria-label={t("provider")}
          value={topView}
          onValueChange={onTopViewChange}
          size={compact ? "sm" : "md"}
          items={[
            { value: "profiles", label: t("launchProfilesTab") },
            { value: "providers", label: t("providerCredentialsTab") },
          ]}
        />
      )}
      <div className="min-w-0 flex-1" />
      <ProviderToolSelect activeTab={activeTab} onTabChange={onTabChange} providerCounts={counts} />
      {actions}
    </div>
  );
}

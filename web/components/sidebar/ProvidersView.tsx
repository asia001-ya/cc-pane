import { useState, useMemo, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Plus, Star, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useProvidersStore } from "@/stores";
import { ProviderAvatar } from "@/components/providers";
import ProviderToolTabs from "@/components/providers/ProviderToolTabs";
import { navigateToSettings } from "@/components/settings/settingsNavigation";
import { CLI_TOOL_TABS } from "@/types/provider";
import type { Provider } from "@/types/provider";
import type { KnownCliTool } from "@/types/terminal";
import { useCliTools } from "@/hooks/useCliTools";
import {
  compatibleCliToolsForProviderType,
  isProviderTypeCompatibleWithCli,
} from "@/utils/providerCompatibility";

export default function ProvidersView() {
  const { t } = useTranslation(["settings", "sidebar"]);
  const providers = useProvidersStore((s) => s.providers);
  const loadProviders = useProvidersStore((s) => s.loadProviders);
  const removeProvider = useProvidersStore((s) => s.removeProvider);
  const setDefault = useProvidersStore((s) => s.setDefault);
  const defaultProviderIds = useProvidersStore((s) => s.defaultProviderIds);
  const { tools: cliTools } = useCliTools();

  const [activeTab, setActiveTab] = useState<KnownCliTool>("claude");

  useEffect(() => { loadProviders(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const providerCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tab of CLI_TOOL_TABS) { counts[tab.id] = 0; }
    for (const p of providers) {
      for (const tool of compatibleCliToolsForProviderType(
        p.providerType,
        cliTools,
        CLI_TOOL_TABS.map((tab) => tab.id),
      )) {
        if (counts[tool] !== undefined) counts[tool]++;
      }
    }
    return counts;
  }, [cliTools, providers]);

  const filteredProviders = useMemo(() =>
    providers.filter((p) => isProviderTypeCompatibleWithCli(p.providerType, activeTab, cliTools)),
    [providers, activeTab, cliTools],
  );

  const handleDelete = useCallback(async (id: string) => {
    try {
      await removeProvider(id);
      toast.success(t("providerDeleted"));
    } catch (e) {
      toast.error(String(e));
    }
  }, [removeProvider, t]);

  const handleSetDefault = useCallback(async (id: string) => {
    try {
      await setDefault(id, activeTab);
      toast.success(t("setAsDefault"));
    } catch (e) {
      toast.error(String(e));
    }
  }, [activeTab, setDefault, t]);

  // 窄栏只做「列表 + 设默认 + 删除」，新增走设置面板的完整表单——保持一份表单实现，
  // 避免窄栏内联表单与设置面板字段漂移（设计文档 §3.3 的既定分工）。
  const handleAdd = useCallback(() => {
    navigateToSettings({ paneId: "provider" });
  }, []);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 shrink-0" style={{ borderBottom: "1px solid var(--app-border)" }}>
        <span className="text-xs font-semibold" style={{ color: "var(--app-text-primary)" }}>
          {t("sidebar:providers", { defaultValue: "Providers" })}
        </span>
        <button
          className="p-1 rounded hover:bg-[var(--app-hover)] transition-colors"
          style={{ color: "var(--app-text-tertiary)" }}
          onClick={handleAdd}
          title={t("addProvider")}
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Tab bar */}
      <div className="px-3 py-1.5 shrink-0" style={{ borderBottom: "1px solid var(--app-border)" }}>
        <ProviderToolTabs
          activeTab={activeTab}
          onTabChange={setActiveTab}
          providerCounts={providerCounts}
        />
      </div>

      {/* Provider list */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {filteredProviders.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 h-20 text-xs">
            <span style={{ color: "var(--app-text-tertiary)" }}>{t("noProviders")}</span>
            <button
              className="text-xs px-3 py-1 rounded transition-colors hover:bg-[var(--app-hover)]"
              style={{ color: "var(--app-accent)" }}
              onClick={handleAdd}
            >
              {t("addProvider")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filteredProviders.map((p) => (
              <ProviderListItem
                key={p.id}
                provider={p}
                isDefault={defaultProviderIds[activeTab] === p.id}
                onDelete={handleDelete}
                onSetDefault={handleSetDefault}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ProviderListItem({ provider, isDefault, onDelete, onSetDefault }: {
  provider: Provider;
  isDefault: boolean;
  onDelete: (id: string) => void;
  onSetDefault: (id: string) => void;
}) {
  const { t } = useTranslation("settings");

  return (
    <div
      className="flex items-center gap-2 px-2 py-1.5 rounded-md group hover:bg-[var(--app-hover)] transition-colors"
    >
      <ProviderAvatar name={provider.name} providerType={provider.providerType} size={24} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium truncate" style={{ color: "var(--app-text-primary)" }}>
            {provider.name}
          </span>
          {isDefault && (
            <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
              {t("defaultBadge")}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
        {!isDefault && (
          <button
            className="p-1 rounded hover:bg-[var(--app-hover)]"
            style={{ color: "var(--app-text-tertiary)" }}
            onClick={() => onSetDefault(provider.id)}
            title={t("setAsDefaultBtn")}
          >
            <Star size={12} />
          </button>
        )}
        <button
          className="p-1 rounded hover:bg-[var(--app-hover)]"
          style={{ color: "var(--app-text-tertiary)" }}
          onClick={() => onDelete(provider.id)}
          title={t("deleteBtn")}
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}

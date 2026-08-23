import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2, Plug, Rocket } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  useDialogStore,
  useProvidersStore,
  useSshMachinesStore,
  useWorkspacesStore,
} from "@/stores";
import { useCliTools } from "@/hooks/useCliTools";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { navigateToSettings } from "@/components/settings/settingsNavigation";
import { CLI_TOOL_TABS, createSystemProvider, isSystemProvider, SYSTEM_PROVIDER_ID, type Provider } from "@/types/provider";
import type {
  CliTool,
  KnownCliTool,
  OpenTerminalOptions,
  Workspace,
  WorkspaceLaunchEnvironment,
  WorkspaceProject,
} from "@/types";
import {
  detectAppPlatform,
  getWorkspaceDefaultEnvironment,
  getWorkspaceLaunchIssueKey,
  getWorkspaceLaunchIssueValues,
  resolveCliEnvironmentDefault,
  resolveWorkspaceProjectLaunchOptions,
  resolveWorkspaceLaunchOptions,
} from "@/utils";
import { isProviderTypeCompatibleWithCli } from "@/utils/providerCompatibility";
import ProviderAvatar from "./ProviderAvatar";

interface ProviderLaunchDialogProps {
  onOpenTerminal: (options: OpenTerminalOptions) => void;
}

type Runtime = WorkspaceLaunchEnvironment;

function isKnownCliTool(cliTool: CliTool): cliTool is KnownCliTool {
  return CLI_TOOL_TABS.some((tab) => tab.id === cliTool);
}

const RUNTIMES: Runtime[] = ["local", "wsl", "ssh"];

function workspaceProject(workspace: Workspace, projectId?: string): WorkspaceProject | null {
  if (!projectId) return null;
  return workspace.projects.find((project) => project.id === projectId) ?? null;
}

function cliLabel(cliTool: CliTool, displayName?: string): string {
  if (displayName) return displayName;
  if (cliTool === "claude") return "Claude Code";
  if (cliTool === "codex") return "Codex";
  if (cliTool === "none") return "Terminal only";
  return cliTool;
}

export default function ProviderLaunchDialog({ onOpenTerminal }: ProviderLaunchDialogProps) {
  const { t } = useTranslation(["launcher", "sidebar"]);
  const open = useDialogStore((state) => state.providerLaunchOpen);
  const context = useDialogStore((state) => state.providerLaunchContext);
  const workspaces = useWorkspacesStore((state) => state.workspaces);
  const providers = useProvidersStore((state) => state.providers);
  const loadProviders = useProvidersStore((state) => state.loadProviders);
  const sshMachines = useSshMachinesStore((state) => state.machines);
  const loadSshMachines = useSshMachinesStore((state) => state.load);
  const { tools, loading: cliToolsLoading } = useCliTools();
  const [cliTool, setCliTool] = useState<CliTool>("claude");
  const [providerId, setProviderId] = useState<string>("");
  const [environment, setEnvironment] = useState<Runtime>("local");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (providers.length === 0) void loadProviders();
    void loadSshMachines();
  }, [open]); // refresh once per open; empty provider/SSH lists are valid results.

  const workspace = useMemo(
    () => context ? workspaces.find((item) => item.id === context.workspaceId) : undefined,
    [context, workspaces],
  );
  const project = useMemo(
    () => workspace ? workspaceProject(workspace, context?.projectId) : null,
    [context?.projectId, workspace],
  );
  const targetAvailable = Boolean(workspace && (!context?.projectId || project));

  const cliOptions = useMemo(() => {
    const known = CLI_TOOL_TABS.map((tab) => ({
      id: tab.id as CliTool,
      label: cliLabel(tab.id),
      installed: tools.find((tool) => tool.id === tab.id)?.installed ?? cliToolsLoading,
    }));
    const extra = tools
      .filter((tool) => !known.some((item) => item.id === tool.id))
      .map((tool) => ({ id: tool.id as CliTool, label: cliLabel(tool.id, tool.displayName), installed: tool.installed }));
    return [...known, ...extra, { id: "none" as CliTool, label: cliLabel("none"), installed: true }];
  }, [cliToolsLoading, tools]);

  const compatibleProviders = useMemo(
    () => cliTool === "none"
      ? []
      : providers.filter((provider) => isProviderTypeCompatibleWithCli(provider.providerType, cliTool, tools)),
    [cliTool, providers, tools],
  );
  const systemProvider = useMemo(
    () => cliTool === "none" ? null : createSystemProvider(t("providerLaunch.systemDefault")),
    [cliTool, t],
  );
  const providerOptions = useMemo(
    () => systemProvider ? [systemProvider, ...compatibleProviders] : compatibleProviders,
    [compatibleProviders, systemProvider],
  );
  const { defaultProvider, initialProvider } = useMemo(() => {
    if (!isKnownCliTool(cliTool)) return { defaultProvider: null, initialProvider: compatibleProviders[0] ?? null };
    const state = useProvidersStore.getState();
    const configuredId = state.defaultProviderIds[cliTool];
    const systemDefault = configuredId === SYSTEM_PROVIDER_ID || (!configuredId && state.systemActive);
    const configured = systemDefault
      ? systemProvider
      : compatibleProviders.find((provider) => provider.id === configuredId) ?? null;
    return {
      defaultProvider: configured,
      initialProvider: configured ?? compatibleProviders[0] ?? null,
    };
  }, [cliTool, compatibleProviders, systemProvider]);

  const runtimeIssues = useMemo(() => {
    if (!workspace || !targetAvailable) {
      return {} as Record<Runtime, ReturnType<typeof resolveWorkspaceLaunchOptions>["issue"]>;
    }
    return Object.fromEntries(RUNTIMES.map((runtime) => [
      runtime,
      project
        ? resolveWorkspaceProjectLaunchOptions({
          workspace,
          project,
          cliTool,
          environment: runtime,
          machines: sshMachines,
          platform: detectAppPlatform(),
        }).issue
        : resolveWorkspaceLaunchOptions({
          workspace,
          cliTool,
          environment: runtime,
          machines: sshMachines,
          platform: detectAppPlatform(),
        }).issue,
    ])) as Record<Runtime, ReturnType<typeof resolveWorkspaceLaunchOptions>["issue"]>;
  }, [cliTool, project, sshMachines, targetAvailable, workspace]);

  const runtimeUnavailable = (runtime: Runtime): boolean => Boolean(project?.ssh && runtime !== "ssh");

  useEffect(() => {
    if (!open) return;
    const configuredCli = useSettingsStore.getState().settings?.general.defaultCliTool;
    const initialCli = cliOptions.some((item) => item.id === configuredCli && item.installed)
      ? configuredCli as CliTool
      : "claude";
    const initialRuntime = workspace && targetAvailable
      ? (project?.ssh
        ? "ssh"
        : resolveCliEnvironmentDefault(workspace, initialCli) ?? getWorkspaceDefaultEnvironment(workspace))
      : "local";
    setCliTool(initialCli);
    setEnvironment(initialRuntime);
    setProviderId("");
    setSubmitting(false);
  }, [context, open, project, targetAvailable, workspace]); // options/providers load after opening; selection is reconciled below.

  useEffect(() => {
    if (!open || cliTool === "none") {
      setProviderId("");
      return;
    }
    if (!providerOptions.some((provider) => provider.id === providerId)) {
      setProviderId(initialProvider?.id ?? "");
    }
  }, [defaultProvider, initialProvider, providerOptions, cliTool, open, providerId]);

  useEffect(() => {
    if (!open || cliToolsLoading || cliTool === "none") return;
    const selected = cliOptions.find((item) => item.id === cliTool);
    if (selected?.installed) return;
    const fallback = cliOptions.find((item) => item.id !== "none" && item.installed);
    setCliTool(fallback?.id ?? "none");
  }, [cliOptions, cliTool, cliToolsLoading, open]);

  useEffect(() => {
    if (runtimeIssues[environment] || runtimeUnavailable(environment)) {
      const firstAvailable = RUNTIMES.find((runtime) => !runtimeIssues[runtime] && !runtimeUnavailable(runtime));
      if (firstAvailable) setEnvironment(firstAvailable);
    }
  }, [environment, project, runtimeIssues]);

  function formatLaunchIssue(issue: NonNullable<ReturnType<typeof resolveWorkspaceProjectLaunchOptions>["issue"]>): string {
    return t(getWorkspaceLaunchIssueKey(issue), {
      ...getWorkspaceLaunchIssueValues(issue),
      defaultValue: {
        local_path_missing: "Local launch requires a workspace path or a local project.",
        path_platform_mismatch: "The saved path belongs to another operating system: {{path}}",
        wsl_unsupported: "WSL is only available on Windows.",
        wsl_path_missing: "WSL launch requires a remote path.",
        wsl_local_path_missing: "WSL launch requires a local anchor path or a WSL project.",
        ssh_machine_missing: "SSH launch requires a selected machine.",
        ssh_machine_not_found: "The saved SSH machine could not be found: {{machineId}}",
        ssh_path_missing: "SSH launch requires a remote path.",
        ssh_project_requires_ssh: "This project is SSH-backed and can only launch in SSH runtime.",
      }[issue.code],
    });
  }

  async function handleLaunch() {
    if (submitting || !workspace || !targetAvailable) return;
    if (cliToolsLoading) return;
    const selectedCli = cliOptions.find((item) => item.id === cliTool);
    if (cliTool !== "none" && !selectedCli?.installed) {
      toast.error(t("providerLaunch.cliRequired"));
      return;
    }
    if (runtimeUnavailable(environment)) {
      toast.error(t("providerLaunch.sshProjectOnly"));
      return;
    }
    const currentProviders = useProvidersStore.getState().providers;
    const currentTools = tools;
    if (cliTool !== "none") {
      const selected = currentProviders.find((provider) => provider.id === providerId);
      if (!isSystemProvider(providerId) && (!selected || !isProviderTypeCompatibleWithCli(selected.providerType, cliTool, currentTools))) {
        toast.error(t("providerLaunch.providerRequired"));
        return;
      }
    }

    setSubmitting(true);
    const launchParams = {
      workspace,
      cliTool,
      environment,
      machines: useSshMachinesStore.getState().machines,
      providerId: cliTool === "none" ? undefined : providerId,
      providerSelection: cliTool === "none" ? "none" as const : "explicit" as const,
    };
    const { options, issue } = project
      ? resolveWorkspaceProjectLaunchOptions({ ...launchParams, project })
      : resolveWorkspaceLaunchOptions(launchParams);
    if (!options || issue) {
      toast.error(formatLaunchIssue(issue ?? { environment, code: "local_path_missing" }));
      setSubmitting(false);
      return;
    }
    onOpenTerminal(options);
    useDialogStore.getState().closeProviderLaunch();
    setSubmitting(false);
  }

  const noProviders = cliTool !== "none" && compatibleProviders.length === 0 && !isSystemProvider(providerId);
  const selectedProvider = providerOptions.find((provider) => provider.id === providerId);
  const workspaceLabel = workspace?.alias || workspace?.name || t("providerLaunch.unknownWorkspace");
  const projectLabel = project?.alias
    || project?.path
    || (!context?.projectId ? workspace?.path || workspaceLabel : t("providerLaunch.unknownProject"));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => next
        ? context && useDialogStore.getState().openProviderLaunch(context)
        : useDialogStore.getState().closeProviderLaunch()}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket className="h-4 w-4 text-[var(--app-accent)]" />
            {t("providerLaunch.title")}
          </DialogTitle>
          <DialogDescription>
            {t("providerLaunch.description", { workspace: workspaceLabel, project: projectLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="font-semibold text-[var(--app-text-secondary)]">{t("providerLaunch.cli")}</span>
            <select
              aria-label={t("providerLaunch.cli")}
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={cliTool}
              onChange={(event) => setCliTool(event.target.value)}
            >
              {cliOptions.map((item) => (
                <option key={item.id} value={item.id} disabled={!item.installed}>
                  {item.label}{!item.installed ? ` (${t("providerLaunch.notInstalled")})` : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="font-semibold text-[var(--app-text-secondary)]">{t("providerLaunch.provider")}</span>
            <div className="flex items-center gap-2">
              {selectedProvider ? (
                <ProviderAvatar name={selectedProvider.name} providerType={selectedProvider.providerType} size={25} />
              ) : (
                <Plug className="h-5 w-5 text-[var(--app-text-tertiary)]" />
              )}
              <select
                aria-label={t("providerLaunch.provider")}
                className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                value={providerId}
                disabled={cliTool === "none"}
                onChange={(event) => setProviderId(event.target.value)}
              >
                <option value="">{t("providerLaunch.providerPlaceholder")}</option>
                {providerOptions.map((provider: Provider) => {
                  const isDefault = defaultProvider?.id === provider.id;
                  return (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}{isDefault ? ` (${t("providerLaunch.default")})` : ""}
                    </option>
                  );
                })}
              </select>
            </div>
            {noProviders ? (
              <div className="flex items-center justify-between gap-2 text-[var(--app-text-tertiary)]">
                <span>{t("providerLaunch.empty")}</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => {
                    useDialogStore.getState().closeProviderLaunch();
                    navigateToSettings({ paneId: "provider" });
                  }}
                >
                  {t("providerLaunch.openSettings")} <ExternalLink className="h-3 w-3" />
                </Button>
              </div>
            ) : null}
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="font-semibold text-[var(--app-text-secondary)]">{t("providerLaunch.environment")}</span>
            <select
              aria-label={t("providerLaunch.environment")}
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={environment}
              onChange={(event) => setEnvironment(event.target.value as Runtime)}
            >
              {RUNTIMES.map((runtime) => {
                const issue = runtimeIssues[runtime];
                const unavailable = runtimeUnavailable(runtime);
                return (
                  <option key={runtime} value={runtime} disabled={!!issue || unavailable}>
                    {t(`env.${runtime}`)}{issue ? ` (${formatLaunchIssue(issue)})` : unavailable ? ` (${t("providerLaunch.sshProjectOnly")})` : ""}
                  </option>
                );
              })}
            </select>
          </label>

          {!targetAvailable ? (
            <div className="text-xs text-[var(--app-status-danger)]">{t("providerLaunch.noProject")}</div>
          ) : null}
          {cliToolsLoading ? (
            <div className="flex items-center gap-2 text-xs text-[var(--app-text-tertiary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("providerLaunch.loading")}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => useDialogStore.getState().closeProviderLaunch()}>
            {t("cancel")}
          </Button>
          <Button
            onClick={() => void handleLaunch()}
            disabled={submitting || cliToolsLoading || !targetAvailable || (cliTool !== "none" && (!providerId || (noProviders && !isSystemProvider(providerId)))) || !!runtimeIssues[environment] || runtimeUnavailable(environment) || (cliTool !== "none" && !cliOptions.find((item) => item.id === cliTool)?.installed)}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("providerLaunch.launch")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import "@/i18n";
import i18n from "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import {
  useDialogStore,
  useProvidersStore,
  useSettingsStore,
  useSshMachinesStore,
  useWorkspacesStore,
} from "@/stores";
import {
  createTestProvider,
  createTestSettings,
  createTestWorkspace,
  createTestWorkspaceProject,
  resetTestDataCounter,
} from "@/test/utils/testData";
import type { CliToolInfo } from "@/types";
import ProviderLaunchDialog from "./ProviderLaunchDialog";

const cliTools: CliToolInfo[] = [
  {
    id: "claude",
    displayName: "Claude Code",
    executable: "claude",
    versionArgs: [],
    installed: true,
    version: "1",
    path: "claude",
    capabilities: {
      supportsProvider: true,
      supportsResume: true,
      supportsMcp: true,
      supportsSystemPrompt: true,
      supportsWorkspace: true,
      supportsProjectHooks: true,
      compatibleProviderTypes: ["anthropic", "proxy"],
    },
  },
  {
    id: "codex",
    displayName: "Codex",
    executable: "codex",
    versionArgs: [],
    installed: true,
    version: "1",
    path: "codex",
    capabilities: {
      supportsProvider: true,
      supportsResume: true,
      supportsMcp: true,
      supportsSystemPrompt: true,
      supportsWorkspace: true,
      supportsProjectHooks: true,
      compatibleProviderTypes: ["open_ai"],
    },
  },
];

vi.mock("@/hooks/useCliTools", () => ({
  useCliTools: () => ({
    tools: cliTools,
    loading: false,
    refresh: vi.fn(),
    getToolById: vi.fn(),
    installedTools: cliTools,
  }),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

function setup(providers = [
  createTestProvider({ id: "claude-provider", name: "Claude Proxy", providerType: "proxy" }),
  createTestProvider({ id: "codex-provider", name: "OpenAI Relay", providerType: "open_ai" }),
]) {
  const project = createTestWorkspaceProject({ id: "project-1", path: "D:/workspace/demo" });
  const workspace = createTestWorkspace({
    id: "workspace-1",
    name: "demo",
    path: "D:/workspace/demo",
    projects: [project],
  });
  useWorkspacesStore.setState({ workspaces: [workspace] });
  useProvidersStore.setState({
    providers,
    systemActive: false,
    defaultProviderIds: { claude: "claude-provider", codex: "codex-provider" },
    loadProviders: vi.fn().mockResolvedValue(undefined),
  });
  useSshMachinesStore.setState({ machines: [], load: vi.fn().mockResolvedValue(undefined) });
  useSettingsStore.setState({ settings: createTestSettings(), loading: false });
  useDialogStore.setState({
    providerLaunchOpen: true,
    providerLaunchContext: { workspaceId: workspace.id, projectId: project.id },
  });
  return { workspace, project };
}

describe("ProviderLaunchDialog", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetTestDataCounter();
    Object.defineProperty(window.navigator, "platform", { value: "Win32", configurable: true });
    await i18n.changeLanguage("en");
    useDialogStore.setState({ providerLaunchOpen: false, providerLaunchContext: null });
  });

  it("按 CLI 能力过滤供应商，并标出当前默认项", async () => {
    setup();
    render(<ProviderLaunchDialog onOpenTerminal={vi.fn()} />);

    const providerSelect = screen.getByRole("combobox", { name: "Provider" });
    expect(providerSelect).toHaveTextContent("Claude Proxy (default)");
    expect(providerSelect).not.toHaveTextContent("OpenAI Relay");

    fireEvent.change(screen.getByRole("combobox", { name: "CLI tool" }), { target: { value: "codex" } });
    expect(providerSelect).toHaveTextContent("OpenAI Relay (default)");
    expect(providerSelect).not.toHaveTextContent("Claude Proxy");
  });

  it("没有兼容供应商时显示空态和设置入口", () => {
    setup([]);
    render(<ProviderLaunchDialog onOpenTerminal={vi.fn()} />);

    expect(screen.getByText("No compatible Providers are configured.")).toBeVisible();
    expect(screen.getByRole("button", { name: /Open Provider settings/i })).toBeVisible();
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
  });

  it("禁用不可用的 SSH 环境并显示原因", () => {
    setup();
    render(<ProviderLaunchDialog onOpenTerminal={vi.fn()} />);

    const runtime = screen.getByRole("combobox", { name: "Runtime" });
    expect(runtime.querySelector('option[value="wsl"]')).not.toBeDisabled();
    expect(runtime.querySelector('option[value="ssh"]')).toBeDisabled();
    expect(runtime.querySelector('option[value="ssh"]')).toHaveTextContent("SSH launch requires a selected machine");
  });

  it("provider 在弹窗打开后被删除时阻止提交", async () => {
    const onOpenTerminal = vi.fn();
    setup();
    render(<ProviderLaunchDialog onOpenTerminal={onOpenTerminal} />);

    // 模拟弹窗未重绘时 Provider 被后台删除：组件仍保留旧选择，提交阶段必须复核最新 store。
    useProvidersStore.getState().providers.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "Launch" }));

    expect(onOpenTerminal).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Select a compatible Provider before launching.");
  });

  it("提交时显式传 providerId 和 providerSelection", async () => {
    const onOpenTerminal = vi.fn();
    setup();
    render(<ProviderLaunchDialog onOpenTerminal={onOpenTerminal} />);

    await userEvent.click(screen.getByRole("button", { name: "Launch" }));

    expect(onOpenTerminal).toHaveBeenCalledWith(expect.objectContaining({
      path: "D:/workspace/demo",
      cliTool: "claude",
      providerId: "claude-provider",
      providerSelection: "explicit",
    }));
    expect(useDialogStore.getState().providerLaunchOpen).toBe(false);
  });

  it("keeps the system default distinct from managed Providers", async () => {
    const onOpenTerminal = vi.fn();
    const { workspace } = setup();
    useProvidersStore.setState({ defaultProviderIds: { claude: "__system__", codex: "codex-provider" } });
    render(<ProviderLaunchDialog onOpenTerminal={onOpenTerminal} />);

    const providerSelect = screen.getByRole("combobox", { name: "Provider" });
    expect(providerSelect).toHaveValue("__system__");
    expect(providerSelect).toHaveTextContent("System environment");
    expect(providerSelect).toHaveTextContent("Claude Proxy");

    await userEvent.click(screen.getByRole("button", { name: "Launch" }));

    expect(onOpenTerminal).toHaveBeenCalledWith(expect.objectContaining({
      path: workspace.path,
      providerId: "__system__",
      providerSelection: "explicit",
    }));
  });

  it("uses the detected system Provider when no explicit default is configured", () => {
    setup();
    useProvidersStore.setState({ systemActive: true, defaultProviderIds: { codex: "codex-provider" } });
    render(<ProviderLaunchDialog onOpenTerminal={vi.fn()} />);

    expect(screen.getByRole("combobox", { name: "Provider" })).toHaveValue("__system__");
  });

  it("does not label the first compatible Provider as default without a configured default", () => {
    setup();
    useProvidersStore.setState({ defaultProviderIds: {}, systemActive: false });
    render(<ProviderLaunchDialog onOpenTerminal={vi.fn()} />);

    const providerSelect = screen.getByRole("combobox", { name: "Provider" });
    expect(providerSelect).toHaveValue("claude-provider");
    expect(providerSelect).not.toHaveTextContent("Claude Proxy (default)");
  });
});

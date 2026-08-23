import { Plug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ContextMenuItem } from "@/components/ui/context-menu";
import { useDialogStore } from "@/stores";

interface ProviderLaunchMenuItemProps {
  workspaceId: string;
  projectId?: string;
  disabled?: boolean;
}

export default function ProviderLaunchMenuItem({
  workspaceId,
  projectId,
  disabled,
}: ProviderLaunchMenuItemProps) {
  const { t } = useTranslation("sidebar");
  return (
    <ContextMenuItem
      disabled={disabled}
      onClick={() => useDialogStore.getState().openProviderLaunch({ workspaceId, projectId })}
    >
      <Plug /> {t("providerLaunch.menuItem")}
    </ContextMenuItem>
  );
}

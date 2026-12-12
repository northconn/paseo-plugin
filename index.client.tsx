import type { PluginClientContext } from "@getpaseo/plugin/client";
import { OverlaysItem, RoleItem } from "./client/composer-items.tsx";
import { NorthConnSettings } from "./client/settings-screen.tsx";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addComposerItem({ id: "northconn-role", Component: RoleItem }),
    client.addComposerItem({ id: "northconn-overlays", Component: OverlaysItem }),
    client.addSettingsScreen({ id: "overlays", title: "NorthConn", icon: "Layers", Component: NorthConnSettings }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}

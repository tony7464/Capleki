import { createContext } from "react";

// What the buttons in the editor's own top bar show and do (see HeaderActions.jsx):
// { status, busy, site, lookOnly, preview, publish, onViewport, openLook }. onViewport(width) is
// told the preview size the owner picked, so it can be kept. openLook() opens the Look dialog.
export const ActionsContext = createContext(null);

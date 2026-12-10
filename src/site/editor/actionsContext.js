import { createContext } from "react";

// What the buttons in the editor's own top bar show and do (see HeaderActions.jsx):
// { status, busy, site, lookOnly, preview, publish, onViewport, openLook, onPuck }. onViewport(width) is
// told the preview size the owner picked, so it can be kept. openLook() opens the Look dialog.
// onPuck(getPuck) is handed the editor's own controls (Puck's useGetPuck) once it is open.
export const ActionsContext = createContext(null);

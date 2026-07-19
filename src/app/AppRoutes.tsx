import { Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { HomeView } from "../views/HomeView";
import { PageView } from "../views/PageView";
import { TrashView } from "../views/TrashView";
import { BackupsView } from "../views/BackupsView";
import { SettingsView } from "../views/SettingsView";
import { WhiteboardsHomeView } from "../views/WhiteboardsHomeView";
import { WhiteboardEditorView } from "../views/WhiteboardEditorView";
import { DocumentToolsHomeView } from "../views/DocumentToolsHomeView";
import { PdfMergeView } from "../views/documentTools/PdfMergeView";
import { PdfSplitView } from "../views/documentTools/PdfSplitView";
import { PdfOrganizeView } from "../views/documentTools/PdfOrganizeView";
import { ImagesToPdfView } from "../views/documentTools/ImagesToPdfView";
import { PdfToImagesView } from "../views/documentTools/PdfToImagesView";
import { PdfMetadataView } from "../views/documentTools/PdfMetadataView";
import { PdfToDocxView } from "../views/documentTools/PdfToDocxView";

/**
 * Route tree, separated from the router wrapper (`AppRouter.tsx`) so tests
 * can mount it inside a `MemoryRouter` with controlled `initialEntries`
 * instead of a real `HashRouter` reading/writing `window.location.hash`.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<HomeView />} />
        <Route path="/page/:pageId" element={<PageView />} />
        <Route path="/trash" element={<TrashView />} />
        <Route path="/backups" element={<BackupsView />} />
        <Route path="/whiteboards" element={<WhiteboardsHomeView />} />
        <Route path="/whiteboards/:whiteboardId" element={<WhiteboardEditorView />} />
        <Route path="/document-tools" element={<DocumentToolsHomeView />} />
        <Route path="/document-tools/pdf-merge" element={<PdfMergeView />} />
        <Route path="/document-tools/pdf-split" element={<PdfSplitView />} />
        <Route path="/document-tools/pdf-organize" element={<PdfOrganizeView />} />
        <Route path="/document-tools/images-to-pdf" element={<ImagesToPdfView />} />
        <Route path="/document-tools/pdf-to-images" element={<PdfToImagesView />} />
        <Route path="/document-tools/pdf-metadata" element={<PdfMetadataView />} />
        <Route path="/document-tools/pdf-to-docx" element={<PdfToDocxView />} />
        <Route path="/settings" element={<SettingsView />} />
      </Route>
    </Routes>
  );
}

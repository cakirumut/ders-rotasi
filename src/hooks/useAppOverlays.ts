import { useCallback, useMemo, useRef, useState } from 'react';
import type { ActiveView, CoursePlaylist } from '../types/study';
import type { SettingsSectionId } from '../utils/settingsDrawer';
import {
  getEffectiveSidebarAutoCloseDelayMs,
  readSidebarAutoHideSettings,
  writeSidebarAutoHideSettings,
  type SidebarAutoHideDelaySeconds,
  type SidebarAutoHideSettings,
} from '../utils/sidebarAutoHide';
import {
  buildConfirmDialogConfig,
  type PendingConfirmAction,
} from '../utils/sessionStorageState';

export function useAppOverlays(activeView: ActiveView, trashedCount: number) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMountedOnce, setSettingsMountedOnce] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<SettingsSectionId>('account');
  const [settingsOpenNonce, setSettingsOpenNonce] = useState(0);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarAutoHideSettings, setSidebarAutoHideSettings] = useState<SidebarAutoHideSettings>(
    () => readSidebarAutoHideSettings()
  );

  const sidebarToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const sidebarSettingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastSettingsOpenerRef = useRef<HTMLElement | null>(null);

  const closeAllOverlays = useCallback(() => {
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setSettingsOpen(false);
    setSidebarOpen(false);
    setPendingConfirm(null);
  }, []);

  const handleOpenSettings = useCallback(
    (section: SettingsSectionId = 'account', opener?: HTMLElement | null) => {
      if (opener) {
        lastSettingsOpenerRef.current = opener;
      } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        lastSettingsOpenerRef.current = document.activeElement;
      }
      setAddModalOpen(false);
      setTrashModalOpen(false);
      setSidebarOpen(false);
      setPendingConfirm(null);
      setSettingsInitialSection(section);
      setSettingsOpenNonce((n) => n + 1);
      setSettingsMountedOnce(true);
      setSettingsOpen(true);
    },
    []
  );

  const handleOpenSettingsFromSidebar = useCallback(
    (opener?: HTMLElement | null) => {
      handleOpenSettings('account', opener);
    },
    [handleOpenSettings]
  );

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleRestoreSettingsFocus = useCallback(() => {
    const gearBtn = sidebarSettingsBtnRef.current;
    if (gearBtn && gearBtn.isConnected && gearBtn.offsetParent !== null) {
      gearBtn.focus();
      return;
    }
    const fallback = lastSettingsOpenerRef.current;
    if (fallback && fallback.isConnected && fallback.offsetParent !== null) {
      fallback.focus();
      return;
    }
    const toggleBtn = sidebarToggleBtnRef.current;
    if (toggleBtn && toggleBtn.isConnected && toggleBtn.offsetParent !== null) {
      toggleBtn.focus();
    }
  }, []);

  const handleOpenSidebar = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setSidebarOpen(true);
  }, []);

  const handleCloseSidebar = useCallback(() => {
    setSidebarOpen(false);
  }, []);

  const handleOpenTrash = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setSidebarOpen(false);
    setTrashModalOpen(true);
  }, []);

  const handleCloseTrash = useCallback(() => {
    if (!pendingConfirm) setTrashModalOpen(false);
  }, [pendingConfirm]);

  const handleRequestPermanentDelete = useCallback((course: CoursePlaylist) => {
    setPendingConfirm({ kind: 'permanent-delete-course', course });
  }, []);

  const handleRequestEmptyTrash = useCallback(() => {
    setPendingConfirm({ kind: 'empty-trash', count: trashedCount });
  }, [trashedCount]);

  const handleOpenAddModal = useCallback(() => {
    setSettingsOpen(false);
    setTrashModalOpen(false);
    setSidebarOpen(false);
    setAddModalOpen(true);
  }, []);

  const handleCloseAddModal = useCallback(() => setAddModalOpen(false), []);
  const handleCancelConfirm = useCallback(() => setPendingConfirm(null), []);

  const handleToggleSidebarAutoHide = useCallback(() => {
    setSidebarAutoHideSettings((prev) => {
      const next: SidebarAutoHideSettings = { ...prev, enabled: !prev.enabled };
      writeSidebarAutoHideSettings(next);
      return next;
    });
  }, []);

  const handleSelectSidebarAutoHideDelay = useCallback(
    (delaySeconds: SidebarAutoHideDelaySeconds) => {
      setSidebarAutoHideSettings((prev) => {
        if (prev.delaySeconds === delaySeconds) return prev;
        const next: SidebarAutoHideSettings = { ...prev, delaySeconds };
        writeSidebarAutoHideSettings(next);
        return next;
      });
    },
    []
  );

  const effectiveSidebarAutoCloseDelayMs = getEffectiveSidebarAutoCloseDelayMs(
    activeView,
    sidebarAutoHideSettings.delaySeconds
  );

  const hasBlockingOverlay = Boolean(
    settingsOpen ||
      addModalOpen ||
      trashModalOpen ||
      pendingConfirm
  );

  const confirmDialogConfig = useMemo(
    () => buildConfirmDialogConfig(pendingConfirm),
    [pendingConfirm]
  );

  return {
    addModalOpen,
    trashModalOpen,
    setTrashModalOpen,
    settingsOpen,
    settingsMountedOnce,
    settingsInitialSection,
    settingsOpenNonce,
    pendingConfirm,
    setPendingConfirm,
    confirmDialogConfig,
    sidebarOpen,
    setSidebarOpen,
    sidebarAutoHideSettings,
    effectiveSidebarAutoCloseDelayMs,
    hasBlockingOverlay,
    sidebarToggleBtnRef,
    sidebarSettingsBtnRef,
    closeAllOverlays,
    handleOpenSettings,
    handleOpenSettingsFromSidebar,
    handleCloseSettings,
    handleRestoreSettingsFocus,
    handleOpenSidebar,
    handleCloseSidebar,
    handleOpenTrash,
    handleCloseTrash,
    handleRequestPermanentDelete,
    handleRequestEmptyTrash,
    handleOpenAddModal,
    handleCloseAddModal,
    handleCancelConfirm,
    handleToggleSidebarAutoHide,
    handleSelectSidebarAutoHideDelay,
  };
}

import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  getDesktopLanAddress,
  isDesktopLocalOriginActive,
  isDesktopShell,
  restartDesktopApp,
} from '@/lib/desktop';
import { listDesktopBindAddresses, type DesktopBindAddress } from '@/lib/desktopBindAddresses';
import { useI18n } from '@/lib/i18n';
import { loadDesktopSettings } from '@/lib/persistence';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import {
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
} from '@/components/sections/shared/SettingsSection';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

import {
  ALL_INTERFACES_ADDRESS,
  LOOPBACK_ADDRESS,
  formatAddressForUrl,
  isLoopbackAddress,
  isWildcardAddress,
  parseBindAddress,
  savedBindAddress,
} from './desktopBindAddress';
import { saveDesktopRestartDrafts, useDesktopRestartDrafts } from './desktopRestartDrafts';

const CUSTOM_CHOICE = 'custom';

export const DesktopNetworkSettings: React.FC = () => {
  const { t } = useI18n();
  const isLocalDesktop = isDesktopShell() && isDesktopLocalOriginActive();
  const [savedHost, setSavedHost] = React.useState(LOOPBACK_ADDRESS);
  const [choice, setChoice] = React.useState(LOOPBACK_ADDRESS);
  const [customText, setCustomText] = React.useState('');
  const [localAddresses, setLocalAddresses] = React.useState<DesktopBindAddress[]>([]);
  const [hasSavedPassword, setHasSavedPassword] = React.useState(false);
  const [draftPassword, setDraftPassword] = React.useState('');
  const [removePassword, setRemovePassword] = React.useState(false);
  const [lanAccessActive, setLanAccessActive] = React.useState(false);
  const [lanAccessBlockedReason, setLanAccessBlockedReason] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [detectedLanAddress, setDetectedLanAddress] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const [data, addresses] = await Promise.all([loadDesktopSettings(), listDesktopBindAddresses()]);
        if (!data) {
          throw new Error(t('settings.openchamber.desktopNetwork.error.loadFailed'));
        }
        if (cancelled) {
          return;
        }

        const host = savedBindAddress(data.desktopBindHost, data.desktopLanAccessEnabled);
        setSavedHost(host);
        setChoice(host);
        setLocalAddresses(addresses);
        setHasSavedPassword(data.hasDesktopUiPassword === true);
        setDraftPassword('');
        setRemovePassword(false);
        setLanAccessActive(data.desktopLanAccessActive === true);
        setLanAccessBlockedReason(data.desktopLanAccessBlockedReason ?? null);
        setError(null);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.loadFailed'));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop, t]);

  const options = React.useMemo(() => {
    const entries = [
      { value: LOOPBACK_ADDRESS, label: t('settings.openchamber.desktopNetwork.field.listenAddressThisComputer') },
      { value: ALL_INTERFACES_ADDRESS, label: t('settings.openchamber.desktopNetwork.field.listenAddressAllNetworks') },
    ];
    for (const entry of localAddresses) {
      if (!entries.some((candidate) => candidate.value === entry.address)) {
        entries.push({ value: entry.address, label: `${entry.address} (${entry.interfaceName})` });
      }
    }
    if (!entries.some((candidate) => candidate.value === savedHost)) {
      entries.push({ value: savedHost, label: savedHost });
    }
    return entries;
  }, [localAddresses, savedHost, t]);

  const draftHost = choice === CUSTOM_CHOICE ? parseBindAddress(customText) : choice;
  const customInvalid = choice === CUSTOM_CHOICE && draftHost === null;
  const networkDraft = draftHost !== null && !isLoopbackAddress(draftHost);
  const hostChanged = draftHost !== null && draftHost !== savedHost;
  const nextPassword = draftPassword.trim();
  const passwordDirty = nextPassword.length > 0 || removePassword;
  const isDirty = hostChanged || passwordDirty;

  React.useEffect(() => {
    if (!isLocalDesktop || !draftHost || !isWildcardAddress(draftHost)) {
      setDetectedLanAddress(null);
      return;
    }

    let cancelled = false;

    void (async () => {
      const address = await getDesktopLanAddress();
      if (!cancelled) {
        setDetectedLanAddress(address);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [draftHost, isLocalDesktop]);

  const currentPort = React.useMemo(() => {
    if (typeof window === 'undefined') {
      return null;
    }

    const runtimeApiBaseUrl = getRuntimeApiBaseUrl();
    const portSource = runtimeApiBaseUrl || window.location.href;
    let parsed = 0;
    try {
      parsed = Number(new URL(portSource).port);
    } catch {
      parsed = Number(window.location.port);
    }
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, []);
  const reachableHost = draftHost && isWildcardAddress(draftHost) ? detectedLanAddress : draftHost;
  const lanUrl = networkDraft && (lanAccessActive || hostChanged) && reachableHost && currentPort
    ? `http://${formatAddressForUrl(reachableHost)}:${currentPort}`
    : null;
  const passwordWillBeSet = nextPassword.length > 0 || (hasSavedPassword && !removePassword);
  const lanRequiresPassword = networkDraft && !passwordWillBeSet;
  const lanBlockedByMissingPassword = !isLoopbackAddress(savedHost) && !lanAccessActive && lanAccessBlockedReason === 'missing-password';
  const lanAddressUnavailable = !isLoopbackAddress(savedHost) && !lanAccessActive && lanAccessBlockedReason === 'address-unavailable' && draftHost === savedHost;
  const lanBlockedByEnterprise = useEnterprisePolicyStore((state) => state.networkAccessBlocked)
    || lanAccessBlockedReason === 'enterprise-mode';
  const setRestartDraft = useDesktopRestartDrafts((state) => state.setDraft);
  const hasPendingRestart = useDesktopRestartDrafts((state) => Boolean(state.patches.app || state.patches.network));
  const saveDisabled = isLoading || isSaving || !hasPendingRestart || lanRequiresPassword || customInvalid;

  React.useEffect(() => {
    const blocked = lanRequiresPassword || customInvalid;
    setRestartDraft('network', isDirty && !blocked ? {
      ...(hostChanged && draftHost ? { desktopBindHost: draftHost } : {}),
      ...(nextPassword ? { desktopUiPassword: nextPassword } : removePassword ? { desktopUiPassword: '' } : {}),
    } : null, blocked);
  }, [customInvalid, draftHost, hostChanged, isDirty, lanRequiresPassword, nextPassword, removePassword, setRestartDraft]);
  React.useEffect(() => () => setRestartDraft('network', null, false), [setRestartDraft]);

  const handlePasswordChange = React.useCallback((value: string) => {
    setDraftPassword(value);
    if (value.trim()) {
      setRemovePassword(false);
    }
  }, []);

  const handleRemovePassword = React.useCallback(() => {
    setDraftPassword('');
    setRemovePassword(true);
    setChoice(LOOPBACK_ADDRESS);
  }, []);

  const handleSaveAndRestart = React.useCallback(async () => {
    setIsSaving(true);
    setError(null);

    try {
      if (!await saveDesktopRestartDrafts()) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.saveFailed'));
      }

      if (draftHost) {
        setSavedHost(draftHost);
      }
      if (nextPassword) {
        setHasSavedPassword(true);
      } else if (removePassword) {
        setHasSavedPassword(false);
      }
      setDraftPassword('');
      setRemovePassword(false);

      const restarted = await restartDesktopApp();
      if (!restarted) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.savedRestartFailed'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.saveFailed'));
      setIsSaving(false);
    }
  }, [draftHost, nextPassword, removePassword, t]);

  if (!isLocalDesktop) {
    return null;
  }

  const selectedLabel = choice === CUSTOM_CHOICE
    ? t('settings.openchamber.desktopNetwork.field.listenAddressCustom')
    : options.find((option) => option.value === choice)?.label ?? choice;

  return (
    <SettingsSection title={t('settings.layout.general.network.title')} contentClassName="space-y-4">
      <SettingsStackedField
        settingsItem="sessions.desktop-ui-password"
        label={(
          <label htmlFor="desktop-ui-password">
            {t('settings.openchamber.desktopPassword.field.password')}
          </label>
        )}
        info={t('settings.openchamber.desktopPassword.field.passwordDescription')}
      >
        <Input
          id="desktop-ui-password"
          type="password"
          className="h-8 min-w-0 flex-1"
          value={draftPassword}
          onChange={(event) => handlePasswordChange(event.target.value)}
          placeholder={t(hasSavedPassword && !removePassword
            ? 'settings.openchamber.desktopPassword.field.passwordSetPlaceholder'
            : 'settings.openchamber.desktopPassword.field.passwordPlaceholder')}
          disabled={isLoading || isSaving}
          required={networkDraft && !passwordWillBeSet}
          aria-invalid={lanRequiresPassword}
        />
        {hasSavedPassword && !removePassword ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleRemovePassword}
            disabled={isLoading || isSaving}
            className="shrink-0 !font-normal"
          >
            {t('settings.openchamber.desktopPassword.actions.removePassword')}
          </Button>
        ) : null}
      </SettingsStackedField>

      <SettingsFieldRow
        settingsItem="sessions.desktop-lan-access"
        label={t('settings.openchamber.desktopNetwork.field.listenAddress')}
        info={t('settings.openchamber.desktopNetwork.field.listenAddressDescription')}
        description={lanBlockedByEnterprise ? (
          <span className="block">{t('settings.openchamber.desktopNetwork.field.enterpriseBlocked')}</span>
        ) : (
          <>
            {networkDraft ? (
              <span className="block text-[var(--status-warning)]/85">
                {t('settings.openchamber.desktopNetwork.field.warning')}
              </span>
            ) : null}
            {lanRequiresPassword || lanBlockedByMissingPassword ? (
              <span className="block text-[var(--status-warning)]/85">
                {t('settings.openchamber.desktopNetwork.field.passwordRequiredWarning')}
              </span>
            ) : null}
            {lanAddressUnavailable ? (
              <span className="block text-[var(--status-warning)]/85">
                {t('settings.openchamber.desktopNetwork.field.addressUnavailable', { address: savedHost })}
              </span>
            ) : null}
          </>
        )}
      >
        <Select
          value={lanBlockedByEnterprise ? LOOPBACK_ADDRESS : choice}
          onValueChange={setChoice}
          disabled={isLoading || isSaving || lanBlockedByEnterprise}
        >
          <SelectTrigger
            aria-label={t('settings.openchamber.desktopNetwork.field.listenAddressAria')}
            className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
          >
            <SelectValue>{lanBlockedByEnterprise ? options[0]?.label : selectedLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM_CHOICE}>
              {t('settings.openchamber.desktopNetwork.field.listenAddressCustom')}
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingsFieldRow>

      {choice === CUSTOM_CHOICE && !lanBlockedByEnterprise ? (
        <SettingsStackedField label={t('settings.openchamber.desktopNetwork.field.listenAddressCustom')}>
          <Input
            className="h-8 min-w-0 flex-1 font-mono"
            value={customText}
            onChange={(event) => setCustomText(event.target.value)}
            placeholder="192.168.1.20"
            aria-label={t('settings.openchamber.desktopNetwork.field.listenAddressCustomAria')}
            aria-invalid={customInvalid && customText.trim().length > 0}
            disabled={isLoading || isSaving}
            autoFocus
          />
        </SettingsStackedField>
      ) : null}

      {customInvalid && customText.trim().length > 0 ? (
        <p className="typography-micro text-[var(--status-error)]">
          {t('settings.openchamber.desktopNetwork.field.listenAddressInvalid')}
        </p>
      ) : null}

      {lanUrl && !lanBlockedByEnterprise ? (
        <p className="typography-meta text-muted-foreground">
          {hostChanged
            ? t('settings.openchamber.desktopNetwork.hint.openAfterRestart')
            : t('settings.openchamber.desktopNetwork.hint.openNow')}
          <span className="font-mono text-foreground">{lanUrl}</span>
        </p>
      ) : null}

      {error ? (
        <p className="typography-micro text-[var(--status-error)]">{error}</p>
      ) : null}

      <Button
        type="button"
        size="xs"
        onClick={handleSaveAndRestart}
        disabled={saveDisabled}
        className="!font-normal"
      >
        {isSaving ? t('settings.common.actions.saving') : t('settings.openchamber.desktopNetwork.actions.saveAndRestart')}
      </Button>
    </SettingsSection>
  );
};

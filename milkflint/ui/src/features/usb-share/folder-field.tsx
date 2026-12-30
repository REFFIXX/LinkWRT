import { tr } from '@/lib/i18n';
// Which folder of a disk to share: a dropdown with all folders, or one dropdown for each level.
import { Fragment, type ReactElement, type ReactNode, useId } from 'react';
import { Button } from '@/components/ui/button';
import { CANNOT_OPEN, type ShareType, TYPES } from './draft';
import { type FolderChoice, LEVEL_FOLDERS, isChosen, targetOf } from './folders';
import { folderOf } from './model';
import { Mistake, Note, SelectField, TechnicalDetails, TextField } from './parts';
import type { SavedShare } from './schema';
import type { Folders } from './use-folders';

const lastName = (path: string): string => path.split('/').at(-1) ?? '';

export function FolderField({
  disk,
  type,
  folders,
  shares: all,
  section,
  connected,
  error,
}: {
  disk: { name: string; root: string };
  type: ShareType;
  folders: Folders;
  /** The shares of this disk. */
  shares: readonly SavedShare[];
  /** The share that this folder is for. Empty for a new share. */
  section: string;
  connected: boolean;
  error: string | undefined;
}): ReactElement {
  const id = useId();
  const { choice } = folders;
  const shares = all.filter((share) => share.section !== section);
  const sharedAs = (path: string): SavedShare | undefined => shares.find((share) => folderOf(share, disk.root) === path);
  const mark = (path: string, text: string): string => {
    const share = sharedAs(path);
    return share === undefined ? text : tr('{0} (shared as {1})', text, share.name);
  };

  if (choice.mode === 'reading')
    return (
      <SelectField id={`${id}-folder`} label={tr('Folder')} value="" disabled>
        <option value="">{tr('Reading the folders…')}</option>
      </SelectField>
    );
  if (choice.mode === 'stopped')
    return (
      <div className="grid gap-3.5">
        <Note tone="warning">
          {choice.error === 'changed' ? (
            <>
              <p>
                <b>{tr('The disk is disconnected.')}</b>
              </p>
              <p>{tr('Nothing was shared. Connect the disk again.')}</p>
            </>
          ) : (
            <p>
              {choice.error === 'mount'
                ? CANNOT_OPEN
                : choice.error === 'busy'
                  ? tr('A disk format is still running.')
                  : choice.error}
            </p>
          )}
        </Note>
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={!connected}
          onClick={() => {
            folders.read(type);
          }}
        >
          {tr('Read the disk again')}
        </Button>
        {error !== undefined && <Mistake>{error}</Mistake>}
      </div>
    );

  const invalid = error !== undefined;
  const special = { list: '', new: 'n:', typed: 't:', whole: 'd:' }[choice.kind];
  const nameField = (label: string, hint: string): ReactElement => (
    <TextField
      id={`${id}-name`}
      label={label}
      hint={hint}
      largeHint
      invalid={invalid}
      value={choice.name}
      onValue={(name) => {
        folders.change({ name });
      }}
    />
  );
  const wholeDisk = type !== 'tm' && (
    <>
      <hr />
      <option value="d:">{mark('', 'The whole disk')}</option>
    </>
  );
  /** Folders in folders have 4 spaces before them for each level. */
  const tree = (indent: number): ReactNode =>
    choice.levels[0]?.folders.map((path) => (
      <option key={path} value={`p:${path}`}>
        {'\u00a0'.repeat(4 * (path.split('/').length - 1 + indent)) + mark(path, lastName(path))}
      </option>
    ));

  return (
    <div className="grid gap-3.5">
      {choice.mode === 'empty' && nameField('Folder', 'This disk has no folders. The router makes this folder on it.')}
      {choice.mode === 'tree' && (
        <>
          <SelectField
            largeHint
            id={`${id}-folder`}
            label={tr('Folder')}
            hint=""
            invalid={invalid && choice.kind !== 'new'}
            value={special !== '' ? special : choice.path.length > 0 ? `p:${choice.path.join('/')}` : ''}
            onValue={(value) => {
              folders.choose(0, value);
            }}
          >
            <option value="">{tr('Choose a folder')}</option>
            <option value="n:">{tr('New folder…')}</option>
            <hr />
            {tree(0)}
            {wholeDisk}
          </SelectField>
          {choice.kind === 'new' && (
            <>
              {nameField('Name of the new folder', 'The router makes this folder.')}
              <SelectField
                largeHint
                id={`${id}-parent`}
                label={tr('Make it inside')}
                hint=""
                value={`p:${choice.path.join('/')}`}
                onValue={(value) => {
                  folders.change({ path: value.slice(2).split('/').filter(Boolean) });
                }}
              >
                <option value="p:">
                  {disk.name} {tr('(not in a folder)')}
                </option>
                {tree(1)}
              </SelectField>
            </>
          )}
        </>
      )}
      {choice.mode === 'levels' &&
        choice.levels.map((level, i) => {
          const base = choice.path.slice(0, i);
          const here = base.at(-1) ?? '';
          const isLast = i === choice.path.length;
          const key = `${i} ${base.join('/')}`;
          if (level.state === 'failed')
            return (
              <p key={key} className="text-sm/4.5 text-muted-foreground">
                The router cannot read the folders inside {here}. You can share all of {here}.
              </p>
            );
          return (
            <Fragment key={key}>
              <SelectField
                largeHint
                id={`${id}-level${i}`}
                label={i === 0 ? tr('Folder') : tr('Folder inside {0} (optional)', here)}
                hint={
                  level.state === 'reading'
                    ? tr('Reading the folders…')
                    : level.more
                      ? tr('This list shows the first {0} folders, A to Z.', LEVEL_FOLDERS)
                      : ''
                }
                invalid={invalid && isLast && choice.kind === 'list'}
                value={isLast ? special : `p:${choice.path.slice(0, i + 1).join('/')}`}
                onValue={(value) => {
                  folders.choose(i, value);
                }}
              >
                <option value="">{i === 0 ? tr('Choose a folder') : tr('Share all of {0}', here)}</option>
                <option value="n:">{i === 0 ? tr('New folder…') : tr('New folder in {0}…', here)}</option>
                {level.folders.length > 0 && <hr />}
                {level.folders.map((name) => {
                  const path = [...base, name].join('/');
                  return (
                    <option key={name} value={`p:${path}`}>
                      {mark(path, name)}
                    </option>
                  );
                })}
                {level.more && <option value="t:">{tr('Folder not in this list…')}</option>}
                {i === 0 && wholeDisk}
              </SelectField>
              {isLast && choice.kind === 'new' && nameField('Name of the new folder', 'The router makes this folder.')}
              {isLast && choice.kind === 'typed' && (
                <TextField
                  id={`${id}-typed`}
                  label={tr('Type the folder')}
                  largeHint
                  hint={tr('Type its name as it is on the disk{0}.', here === '' ? '' : tr(', inside {0}', here))}
                  invalid={invalid}
                  value={choice.typed}
                  onValue={(typed) => {
                    folders.change({ typed });
                  }}
                />
              )}
            </Fragment>
          );
        })}
      <p role="status" className="sr-only">
        {choice.levels.length > 1 && levelNews(choice)}
      </p>
      {choice.levels.some((level) => level.skipped) && (
        <p className="text-sm/4.5 text-muted-foreground">
          {tr('Some folders are not in this list, because sharing cannot use their names.')}
        </p>
      )}
      {isChosen(choice) && (
        <Summary disk={disk} type={type} choice={choice} shares={shares} same={sharedAs(targetOf(choice).join('/'))} />
      )}
      {error !== undefined && <Mistake>{error}</Mistake>}
      {isChosen(choice) && type !== 'media' && (
        <TechnicalDetails
          lines={[
            `Folder on the disk:  /${targetOf(choice).join('/')}`,
            ...(disk.root === '' ? [] : [`Full path:           ${[disk.root, ...targetOf(choice)].join('/')}`]),
          ]}
        />
      )}
    </div>
  );
}

/** For screen readers: what the router found in the folder. */
function levelNews(choice: FolderChoice): string {
  const level = choice.levels.at(-1);
  const here = choice.path.at(-1) ?? '';
  if (level === undefined || level.state === 'reading' || level.state === 'failed') return '';
  if (level.folders.length === 0) return tr('{0} has no folders in it.', here);
  return tr(
    '{0} has {1}{2} folders. You can choose one in the next list.',
    here,
    level.more ? tr('more than ') : '',
    level.folders.length,
  );
}

/** What the share gives access to, and which other shares overlap with it. */
function Summary({
  disk,
  type,
  choice,
  shares,
  same,
}: {
  disk: { name: string; root: string };
  type: ShareType;
  choice: FolderChoice;
  shares: readonly SavedShare[];
  same: SavedShare | undefined;
}): ReactElement {
  const path = targetOf(choice).join('/');
  const isNew = choice.kind === 'new';
  // A media library gives nobody access to its files.
  const others = shares
    .filter((share) => share.type !== 'media')
    .map((share) => ({ name: share.name, path: folderOf(share, disk.root) }));
  const inside = others.filter((share) => share.path !== '' && (path === '' || share.path.startsWith(`${path}/`)));
  const around =
    path === '' || type === 'media' ? undefined : others.find((share) => share.path === '' || path.startsWith(`${share.path}/`));
  return (
    <>
      {choice.kind === 'whole' ? (
        <p className="text-xs [overflow-wrap:anywhere]">
          {tr('Shares everything on')} <b>{disk.name}</b>
          {tr(', including files that you add later.')}
        </p>
      ) : (
        <p className="text-xs [overflow-wrap:anywhere]">
          {tr('Shares')} <b>{[disk.name, ...targetOf(choice)].join(' › ')}</b>
          {isNew ? tr('. This folder is new.') : tr(' and everything in it.')}
        </p>
      )}
      {same !== undefined && !isNew && (
        <p className="text-sm/4.5 text-muted-foreground">
          This folder is also shared as {same.name} ({TYPES[same.type].title}).
        </p>
      )}
      {!isNew && inside.length > 0 && (
        <Note tone="warning">
          <p>
            {tr('It includes')} {inside.map((share) => tr('{0}, shared as {1}', lastName(share.path), share.name)).join('; ')}.{' '}
            {type === 'media'
              ? tr('TVs and players can then also play the files in it.')
              : tr('People with access to this new share can also open it.')}
          </p>
        </Note>
      )}
      {around !== undefined && (
        <Note tone="warning">
          <p>
            This folder is inside {around.path === '' ? tr('the whole disk') : lastName(around.path)}
            {tr(', shared as')} {around.name}. People with access to {around.name} {tr('can already open it.')}
          </p>
        </Note>
      )}
    </>
  );
}

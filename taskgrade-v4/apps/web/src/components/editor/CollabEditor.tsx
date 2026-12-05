/**
 * Real-time collaborative code editor.
 *
 *  Yjs Y.Doc  <──CRDT updates──>  HocuspocusProvider  <──WebSocket──>  collab server
 *     │
 *     └── Y.Text "content" ── y-codemirror.next binding ── CodeMirror 6 view
 *
 * Every keystroke becomes a tiny CRDT update; concurrent edits from several
 * people merge deterministically without locks. Remote cursors/selections
 * travel through the Yjs awareness protocol. If the network drops, edits are
 * kept locally and synced on reconnect.
 */
import { HocuspocusProvider } from '@hocuspocus/provider';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { api } from '../../api';
import type { CodeFile } from '../../types';
import { languageExtension } from './languages';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'denied';

export interface Peer {
  clientId: number;
  name: string;
  color: string;
  self: boolean;
}

interface Props {
  taskId: string;
  workspaceId: string;
  file: CodeFile;
  readOnly: boolean;
  me: { name: string; color: string };
  onStatus: (s: ConnectionStatus) => void;
  onPeers: (peers: Peer[]) => void;
}

const collabUrl = () => `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/collab`;

const editorTheme = EditorView.theme({
  '&': { height: '100%' },
  '.cm-ySelectionInfo': { fontFamily: 'Inter, system-ui, sans-serif', fontSize: '11px', padding: '1px 4px', opacity: 1 },
});

export function CollabEditor({ taskId, workspaceId, file, readOnly, me, onStatus, onPeers }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // Keep latest callbacks without re-creating the connection.
  const cb = useRef({ onStatus, onPeers });
  cb.current = { onStatus, onPeers };

  useEffect(() => {
    if (!host.current) return;
    const ydoc = new Y.Doc();

    const provider = new HocuspocusProvider({
      url: collabUrl(),
      name: `ws.${workspaceId}.${file.id}`,
      document: ydoc,
      // Called on every (re)connect: fetch a fresh single-use ticket from the API.
      token: async () => {
        const res = await api<{ ticket: string }>(`/tasks/${taskId}/workspace/ticket`, { method: 'POST' });
        return res.ticket;
      },
      onStatus: ({ status }) => cb.current.onStatus(status as ConnectionStatus),
      onAuthenticationFailed: () => cb.current.onStatus('denied'),
    });

    const awareness = provider.awareness!;
    provider.setAwarenessField('user', { name: me.name, color: me.color, colorLight: `${me.color}33` });

    const publishPeers = () => {
      const peers: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        const u = state.user as { name?: string; color?: string } | undefined;
        if (u?.name) peers.push({ clientId, name: u.name, color: u.color ?? '#888', self: clientId === ydoc.clientID });
      });
      cb.current.onPeers(peers);
    };
    awareness.on('change', publishPeers);

    const ytext = ydoc.getText('content');
    const undoManager = new Y.UndoManager(ytext);

    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: ytext.toString(),
        extensions: [
          keymap.of(yUndoManagerKeymap), // CRDT-aware undo: you only undo your own edits
          basicSetup,
          languageExtension(file.language),
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          EditorState.tabSize.of(2),
          editorTheme,
          yCollab(ytext, awareness, { undoManager }),
        ],
      }),
    });

    return () => {
      awareness.off('change', publishPeers);
      view.destroy();
      provider.destroy();
      ydoc.destroy();
    };
  }, [taskId, workspaceId, file.id, file.language, readOnly, me.name, me.color]);

  return <div className="ide-editor" ref={host} />;
}

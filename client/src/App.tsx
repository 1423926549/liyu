import React, { useState } from 'react';
import { AppProvider, useApp } from './stores/AppContext.tsx';
import { CallProvider } from './stores/CallContext.tsx';
import { AddFriendModal } from './components/AddFriendModal.tsx';
import { AiBotSettingsModal } from './components/AiBotSettingsModal.tsx';
import { AppSettingsModal } from './components/AppSettingsModal.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { CallOverlay } from './components/CallOverlay.tsx';
import { ChatWindow } from './components/ChatWindow.tsx';
import { ContactsDetailPane, ContactsListPane } from './components/ContactsPanel.tsx';
import type { SelectedContactTarget } from './components/ContactsPanel.tsx';
import { ConversationList } from './components/ConversationList.tsx';
import { CreateGroupModal } from './components/CreateGroupModal.tsx';
import { MomentsPanel } from './components/MomentsPanel.tsx';
import { ProfileSettingsModal } from './components/ProfileSettingsModal.tsx';
import { SidebarNav } from './components/SidebarNav.tsx';

const DesktopShell: React.FC = () => {
  const { currentUser, activeTab, toast, aiSettingsOpen } = useApp();
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contactSelection, setContactSelection] = useState<SelectedContactTarget>({
    kind: 'requests',
  });

  if (!currentUser) {
    return <AuthScreen />;
  }

  return (
    <div className="h-full w-full flex bg-[var(--wf-canvas)] text-[var(--wf-text)] overflow-hidden relative">
      <SidebarNav
        onOpenProfile={() => setProfileOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {activeTab === 'chats' && (
        <>
          <ConversationList
            onOpenAddFriend={() => setAddFriendOpen(true)}
            onOpenCreateGroup={() => setCreateGroupOpen(true)}
          />
          <ChatWindow />
        </>
      )}

      {activeTab === 'contacts' && (
        <>
          <ContactsListPane
            selected={contactSelection}
            onSelect={setContactSelection}
            onOpenAddFriend={() => setAddFriendOpen(true)}
            onOpenCreateGroup={() => setCreateGroupOpen(true)}
          />
          <ContactsDetailPane
            selected={contactSelection}
            onOpenAddFriend={() => setAddFriendOpen(true)}
          />
        </>
      )}

      {activeTab === 'moments' && <MomentsPanel />}

      {addFriendOpen && <AddFriendModal onClose={() => setAddFriendOpen(false)} />}
      {createGroupOpen && (
        <CreateGroupModal onClose={() => setCreateGroupOpen(false)} />
      )}
      {profileOpen && (
        <ProfileSettingsModal onClose={() => setProfileOpen(false)} />
      )}
      {settingsOpen && (
        <AppSettingsModal onClose={() => setSettingsOpen(false)} />
      )}
      {aiSettingsOpen && <AiBotSettingsModal />}

      <CallOverlay />

      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#1E2633] text-white text-xs font-medium px-4 py-2 rounded-full shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <CallProvider>
        <DesktopShell />
      </CallProvider>
    </AppProvider>
  );
}

export default App;

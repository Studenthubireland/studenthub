
(() => {
    if (window.studentHubMessagesLoaded) return;
    window.studentHubMessagesLoaded = true;

    const client = window.studentHubClient;

    if (!client) {
        console.error("Student Hub Messages: Supabase client unavailable.");
        window.studentHubMessagesLoaded = false;
        return;
    }

    let currentConversation = null;
    let activeConversation = null;
    let conversations = [];
    let friends = [];
    let currentUser = null;
    let groupMembers = [];
    let isGroupOwner = false;
    let ui;

    let polling = false;
    let pollTimer = null;

    let friendPresence = new Map();
    let conversationContacts = new Map();
    let presenceTimer = null;
    let lastPresenceRefresh = 0;
    let presenceBusy = false;

    function el(tag, className = "", text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    // CUSTOM APPEARANCE
    const appearanceColours = [
        "#FFFFFF", "#AAAAAA", "#55AAFF", "#55FF55",
        "#FFAA00", "#FF55FF", "#FF5555", "#00FFFF"
    ];

    const appearanceFonts = {
        default: "inherit",
        arial: "Arial, sans-serif",
        georgia: "Georgia, serif",
        courier: '"Courier New", monospace',
        verdana: "Verdana, sans-serif",
        trebuchet: '"Trebuchet MS", sans-serif'
    };

    function safeAppearanceColour(value) {
        return appearanceColours.includes(value) ? value : "#FFFFFF";
    }

    function safeAppearanceFont(value) {
        return Object.prototype.hasOwnProperty.call(appearanceFonts, value)
            ? appearanceFonts[value]
            : "inherit";
    }

    function button(text, className, handler) {
        const b = el("button", className, text);
        b.type = "button";
        b.addEventListener("click", handler);
        return b;
    }

    // MESSAGE MENU STYLES
    function addMessageMenuStyles() {
        if (document.getElementById("studentHubMessageMenuStyles")) return;

        const style = el("style");
        style.id = "studentHubMessageMenuStyles";

        style.textContent = `
            .message-delete-container {
                position: relative;
                display: flex;
                justify-content: flex-end;
                margin-top: 5px;
            }

            .message-delete-toggle {
                background: transparent;
                border: 1px solid rgba(54,201,176,0.2);
                color: #aab8c5;
                border-radius: 8px;
                padding: 2px 10px;
                cursor: pointer;
                font-size: 19px;
                line-height: 1.3;
                transition: background .2s, color .2s, border-color .2s;
            }

            .message-delete-toggle:hover {
                color: #36C9B0;
                background: rgba(54,201,176,0.09);
                border-color: rgba(54,201,176,0.5);
            }

            .message-delete-menu {
                position: absolute;
                right: 0;
                bottom: calc(100% + 6px);
                z-index: 1000;
                min-width: 185px;
                padding: 6px;
                background: #101923;
                border: 1px solid rgba(54,201,176,0.3);
                border-radius: 11px;
                box-shadow: 0 10px 30px rgba(0,0,0,0.4);
            }

            .message-delete-menu[hidden] {
                display: none !important;
            }

            .message-delete-option {
                display: block;
                width: 100%;
                padding: 10px 12px;
                text-align: left;
                background: transparent;
                border: none;
                border-radius: 7px;
                color: #e8edf2;
                cursor: pointer;
                font-size: 13px;
            }

            .message-delete-option:hover {
                background: rgba(54,201,176,0.1);
            }

            .message-delete-option.danger {
                color: #ff7777;
            }

            .message-delete-option.danger:hover {
                background: rgba(255,80,80,0.12);
            }

            .message-delete-toggle:focus-visible,
            .message-delete-option:focus-visible {
                outline: 2px solid #36C9B0;
                outline-offset: 2px;
            }
        `;

        document.head.append(style);
    }

    function closeMessageMenus(except = null) {
        document.querySelectorAll(".message-delete-menu").forEach(menu => {
            if (menu !== except) {
                menu.hidden = true;
                const toggle = menu.parentElement?.querySelector(
                    ".message-delete-toggle"
                );
                toggle?.setAttribute("aria-expanded", "false");
            }
        });
    }

    function createInterface() {
        addMessageMenuStyles();

        const toggle = button("Messages", "", async () => {
            ui.sidebar.classList.add("open");
            await refreshAll();
        });
        toggle.id = "messagesToggle";

        const sidebar = el("aside");
        sidebar.id = "messagesSidebar";

        const header = el("div", "messages-header");
        header.append(el("h2", "", "Messages"));
        header.append(button("×", "messages-close", () => {
            sidebar.classList.remove("open");
        }));

        const refresh = button("↻ Refresh", "messages-new-message", refreshAll);

        const newMessage = button("+ New Message", "messages-new-message", async () => {
            ui.friendPanel.hidden = !ui.friendPanel.hidden;

            if (!ui.friendPanel.hidden) {
                await loadFriends();
                ui.friendSearch.focus();
            }
        });

        const newGroup = button("+ Create Group Chat", "messages-new-message", async () => {
            await loadFriends();
            openGroupPopup();
        });

        const friendPanel = el("div", "messages-friends-panel");
        friendPanel.hidden = true;

        const friendSearch = el("input", "messages-search");
        friendSearch.placeholder = "Search friends...";

        const friendList = el("div", "messages-friends-list");
        friendPanel.append(friendSearch, friendList);

        const search = el("input", "messages-search");
        search.placeholder = "Search conversations...";

        const list = el("div", "messages-list");
        list.id = "messagesList";

        sidebar.append(header, refresh, newMessage, newGroup, friendPanel, search, list);

        // GROUP CREATION POPUP
        const groupOverlay = el("div", "messages-group-overlay");
        groupOverlay.hidden = true;

        const groupPopup = el("div", "messages-group-popup");

        const groupHeader = el("div", "messages-header");
        groupHeader.append(el("h2", "", "Create Group Chat"));
        groupHeader.append(button("×", "messages-close", closeGroupPopup));

        const groupName = el("input", "messages-search");
        groupName.placeholder = "Enter a group name...";
        groupName.maxLength = 50;

        const groupSearch = el("input", "messages-search");
        groupSearch.placeholder = "Search friends...";

        const selectedCount = el("p", "messages-empty", "0 friends selected");
        const groupFriendList = el("div", "messages-friends-list");

        const createGroup = button(
            "Create Group",
            "messages-new-message",
            createGroupConversation
        );

        const cancelGroup = button(
            "Cancel",
            "messages-new-message",
            closeGroupPopup
        );

        const groupActions = el("div", "messages-group-actions");
        groupActions.append(cancelGroup, createGroup);

        groupPopup.append(
            groupHeader,
            el("label", "", "Group name"),
            groupName,
            el("p", "messages-empty", "Choose at least 2 friends."),
            groupSearch,
            selectedCount,
            groupFriendList,
            groupActions
        );

        groupOverlay.append(groupPopup);
        document.body.append(groupOverlay);

        // GROUP MANAGEMENT POPUP
        const manageOverlay = el("div", "messages-group-overlay");
        manageOverlay.hidden = true;

        const managePopup = el("div", "messages-group-popup");

        const manageHeader = el("div", "messages-header");
        manageHeader.append(el("h2", "", "Group Settings"));
        manageHeader.append(button("×", "messages-close", closeManagePopup));

        const manageName = el("input", "messages-search");
        manageName.maxLength = 50;

        const renameButton = button(
            "Save Group Name",
            "messages-new-message",
            renameGroup
        );

        const memberTitle = el("h3", "", "Members");
        const memberList = el("div", "messages-friends-list");

        const addSearch = el("input", "messages-search");
        addSearch.placeholder = "Search friends to add...";

        const addList = el("div", "messages-friends-list");

        const leaveButton = button(
            "Leave Group",
            "messages-new-message",
            leaveGroup
        );

        managePopup.append(
            manageHeader,
            el("label", "", "Group name"),
            manageName,
            renameButton,
            memberTitle,
            memberList,
            el("h3", "", "Add friends"),
            addSearch,
            addList,
            leaveButton
        );

        manageOverlay.append(managePopup);
        document.body.append(manageOverlay);

        // CHAT WINDOW
        const chat = el("section");
        chat.id = "messagesChat";

        const chatHeader = el("div", "messages-chat-header");

        const chatTitle = el("strong", "", "Conversation");
        chatTitle.id = "messagesChatTitle";

        const settingsButton = button(
            "⚙ Group Settings",
            "messages-new-message",
            openManagePopup
        );
        settingsButton.hidden = true;

        const chatClose = button("×", "messages-close", () => {
            chat.classList.remove("open");
            currentConversation = null;
            activeConversation = null;
        });

        chatHeader.append(chatTitle, settingsButton, chatClose);

        const history = el("div");
        history.id = "messagesChatHistory";

        const compose = el("form", "messages-compose");

        const input = el("input");
        input.id = "messagesInput";
        input.placeholder = "Write a message...";
        input.maxLength = 5000;
        input.autocomplete = "off";
        input.required = true;

        const send = el("button", "", "Send");
        send.id = "messagesSend";
        send.type = "submit";

        compose.append(input, send);
        chat.append(chatHeader, history, compose);

        document.body.append(toggle, sidebar, chat);

        ui = {
            sidebar,
            list,
            chat,
            history,
            chatTitle,
            input,
            friendList,
            friendPanel,
            friendSearch,
            groupOverlay,
            groupName,
            groupSearch,
            groupFriendList,
            selectedCount,
            createGroup,
            manageOverlay,
            manageName,
            memberList,
            addSearch,
            addList,
            settingsButton
        };

        friendSearch.addEventListener("input", () => {
            renderFriends(friendSearch.value);
        });

        groupSearch.addEventListener("input", () => {
            renderGroupFriends(groupSearch.value);
        });

        search.addEventListener("input", () => {
            renderConversations(search.value);
        });

        addSearch.addEventListener("input", () => {
            renderAddFriends(addSearch.value);
        });

        groupOverlay.addEventListener("click", event => {
            if (event.target === groupOverlay) closeGroupPopup();
        });

        manageOverlay.addEventListener("click", event => {
            if (event.target === manageOverlay) closeManagePopup();
        });

        document.addEventListener("click", event => {
            if (!event.target.closest(".message-delete-container")) {
                closeMessageMenus();
            }
        });

        compose.addEventListener("submit", sendMessage);

        return ui;
    }

    async function loadUser() {
        const { data, error } = await client.auth.getUser();

        if (error || !data.user) {
            console.error("Could not load logged-in user:", error);
            return false;
        }

        currentUser = data.user;
        return true;
    }

    async function refreshAll() {
        await loadFriends();
        await loadConversations();

        if (currentConversation) {
            await loadMessages();
        }
    }

    // AUTOMATIC MESSAGE REFRESHING
    async function automaticRefresh() {
        if (polling || document.hidden || !ui) return;

        const sidebarOpen = ui.sidebar.classList.contains("open");
        const chatOpen = ui.chat.classList.contains("open");

        if (!sidebarOpen && !chatOpen) return;

        polling = true;

        try {
            await loadConversations();

            if (Date.now() - lastPresenceRefresh >= 15000) {
                await loadFriendsPresence();
            }

            if (chatOpen && currentConversation) {
                await loadMessages(true, false);
            }
        } catch (error) {
            console.error("Automatic message refresh failed:", error);
        } finally {
            polling = false;
        }
    }

    function startAutomaticRefresh() {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(automaticRefresh, 5000);
    }

    async function loadFriends() {
        if (!currentUser) return;

        const { data, error } = await client.rpc("get_my_friends");

        if (error) {
            console.error("Could not load friends:", error.message);
            ui.friendList.replaceChildren(
                el("p", "messages-empty", "Could not load friends.")
            );
            return;
        }

        friends = data || [];

        await loadFriendsPresence();

        renderFriends();
        renderGroupFriends();

        if (!ui.manageOverlay.hidden) {
            renderAddFriends(ui.addSearch.value);
        }
    }

    function presenceLabel(friendId) {
        const presence = friendPresence.get(friendId);
        const label = el("span", "friend-presence");

        label.style.display = "block";
        label.style.fontSize = "12px";
        label.style.marginTop = "2px";

        if (presence && presence.is_online) {
            label.textContent = "● Online";
            label.style.color = "#22c55e";
            return label;
        }

        label.style.color = "#999";

        if (presence && presence.last_seen) {
            const elapsed = Math.max(
                0,
                Date.now() - new Date(presence.last_seen).getTime()
            );

            const minutes = Math.floor(elapsed / 60000);

            let lastSeenText;

            if (minutes < 1) lastSeenText = "Last seen just now";
            else if (minutes < 60) lastSeenText = `Last seen ${minutes}m ago`;
            else if (minutes < 1440) lastSeenText = `Last seen ${Math.floor(minutes / 60)}h ago`;
            else lastSeenText = `Last seen ${Math.floor(minutes / 1440)}d ago`;

            label.textContent = `○ Offline · ${lastSeenText}`;
        } else {
            label.textContent = "○ Offline";
        }

        return label;
    }

    async function loadFriendsPresence() {
        if (!currentUser || presenceBusy) return;

        presenceBusy = true;

        try {
            const { data, error } = await client.rpc("get_my_friends_presence");

            if (error) throw error;

            friendPresence = new Map(
                (data || []).map(item => [item.friend_id, item])
            );

            lastPresenceRefresh = Date.now();

            if (ui) {
                renderFriends(ui.friendSearch.value);
                renderGroupFriends(ui.groupSearch.value);

                if (!ui.manageOverlay.hidden) {
                    renderAddFriends(ui.addSearch.value);
                }
            }
        } catch (error) {
            console.error(
                "Could not load friends' online status:",
                error.message
            );
        } finally {
            presenceBusy = false;
        }
    }

    async function setMyPresence(isOnline) {
        if (!currentUser) return;

        const { error } = await client.rpc("set_my_presence", {
            p_is_online: isOnline
        });

        if (error) {
            console.error("Could not update online status:", error.message);
        }
    }

    function startPresenceHeartbeat() {
        if (presenceTimer) clearInterval(presenceTimer);

        void setMyPresence(true);

        presenceTimer = setInterval(() => {
            if (!document.hidden) {
                void setMyPresence(true);
            }
        }, 30000);

        document.addEventListener("visibilitychange", () => {
            void setMyPresence(!document.hidden);

            if (!document.hidden) {
                lastPresenceRefresh = 0;
                void loadFriendsPresence();
            }
        });

        window.addEventListener("pagehide", () => {
            void setMyPresence(false);
        });
    }

    function renderFriends(filter = "") {
        ui.friendList.replaceChildren();

        const filtered = friends.filter(friend =>
            (friend.username || "").toLowerCase().includes(filter.toLowerCase())
        );

        if (!filtered.length) {
            ui.friendList.append(
                el("p", "messages-empty", "No friends found.")
            );
            return;
        }

        filtered.forEach(friend => {
            const item = button(
                "",
                "messages-friend",
                () => startPrivateConversation(friend)
            );

            item.append(el("span", "", friend.username || "Student"));
            item.append(presenceLabel(friend.friend_id));

            ui.friendList.append(item);
        });
    }

    function openGroupPopup() {
        ui.groupOverlay.hidden = false;
        ui.groupName.value = "";
        ui.groupSearch.value = "";
        renderGroupFriends();
        ui.groupName.focus();
    }

    function closeGroupPopup() {
        ui.groupOverlay.hidden = true;
    }

    function updateSelectedCount() {
        const count = ui.groupFriendList.querySelectorAll(
            'input[type="checkbox"]:checked'
        ).length;

        ui.selectedCount.textContent =
            `${count} friend${count === 1 ? "" : "s"} selected`;

        ui.createGroup.disabled = count < 2;
    }

    function renderGroupFriends(filter = "") {
        const selected = new Set(
            [...ui.groupFriendList.querySelectorAll(
                'input[type="checkbox"]:checked'
            )].map(input => input.value)
        );

        ui.groupFriendList.replaceChildren();

        const filtered = friends.filter(friend =>
            (friend.username || "").toLowerCase().includes(filter.toLowerCase())
        );

        if (!filtered.length) {
            ui.groupFriendList.append(
                el("p", "messages-empty", "No friends found.")
            );
            return;
        }

        filtered.forEach(friend => {
            const label = el("label", "messages-friend");
            const checkbox = el("input");

            checkbox.type = "checkbox";
            checkbox.value = friend.friend_id;
            checkbox.checked = selected.has(friend.friend_id);
            checkbox.addEventListener("change", updateSelectedCount);

            const friendInfo = el("span", "");
            friendInfo.append(el("span", "", friend.username || "Student"));
            friendInfo.append(presenceLabel(friend.friend_id));

            label.append(checkbox, friendInfo);
            ui.groupFriendList.append(label);
        });

        updateSelectedCount();
    }

    async function createGroupConversation() {
        const name = ui.groupName.value.trim();

        const selectedIds = [
            ...ui.groupFriendList.querySelectorAll(
                'input[type="checkbox"]:checked'
            )
        ].map(input => input.value);

        if (name.length < 2 || name.length > 50) {
            alert("Group name must be between 2 and 50 characters.");
            return;
        }

        if (selectedIds.length < 2 || selectedIds.length > 30) {
            alert("Select between 2 and 30 friends.");
            return;
        }

        ui.createGroup.disabled = true;
        ui.createGroup.textContent = "Creating...";

        try {
            const { data, error } = await client.rpc(
                "create_group_conversation",
                {
                    p_group_name: name,
                    p_friend_ids: selectedIds
                }
            );

            if (error) throw error;
            if (!data) throw new Error("The group could not be created.");

            closeGroupPopup();
            await loadConversations();

            const conversation = conversations.find(item =>
                item.conversation_id === data
            ) || {
                conversation_id: data,
                conversation_type: "group",
                group_name: name
            };

            await openConversation(conversation);
        } catch (error) {
            alert("Could not create group: " + error.message);
        } finally {
            ui.createGroup.disabled = false;
            ui.createGroup.textContent = "Create Group";
            updateSelectedCount();
        }
    }

    async function startPrivateConversation(friend) {
        if (!friend.friend_id) {
            alert("We couldn't identify this friend.");
            return;
        }

        const { data, error } = await client.rpc(
            "create_private_conversation",
            {
                p_friend_id: friend.friend_id
            }
        );

        if (error) {
            alert("Could not start conversation: " + error.message);
            return;
        }

        if (!data) {
            alert("The conversation could not be created.");
            return;
        }

        ui.friendPanel.hidden = true;

        await loadConversations();

        const conversation = conversations.find(item =>
            item.conversation_id === data
        ) || {
            conversation_id: data,
            conversation_type: "direct",
            group_name: friend.username || "Direct message"
        };

        if (conversation.conversation_type === "direct") {
            conversation.group_name = friend.username || "Direct message";
        }

        await openConversation(conversation);
    }

    async function loadConversationContacts() {
        const { data, error } = await client.rpc(
            "get_my_direct_conversation_contacts"
        );

        if (error) {
            console.error(
                "Could not load conversation contacts:",
                error.message
            );
            return;
        }

        conversationContacts = new Map(
            (data || []).map(contact => [
                contact.conversation_id,
                contact
            ])
        );
    }

    function conversationDisplayName(conversation) {
        if (conversation.conversation_type === "direct") {
            const contact = conversationContacts.get(
                conversation.conversation_id
            );

            return contact?.friend_username ||
                conversation.group_name ||
                "Direct message";
        }

        return conversation.group_name || "Group chat";
    }

    async function loadConversations() {
        if (!currentUser && !(await loadUser())) return;

        const { data, error } = await client.rpc("get_my_conversations");

        if (error) {
            console.error("Could not load conversations:", error.message);

            ui.list.replaceChildren(
                el("p", "messages-empty", "Could not load conversations.")
            );
            return;
        }

        conversations = data || [];

        await loadConversationContacts();

        renderConversations();
    }

    function renderConversations(filter = "") {
        ui.list.replaceChildren();

        const filtered = conversations.filter(conversation => {
            const name = conversationDisplayName(conversation);
            return name.toLowerCase().includes(filter.toLowerCase());
        });

        const direct = filtered.filter(c => c.conversation_type === "direct");
        const groups = filtered.filter(c => c.conversation_type === "group");

        function addSection(title, items) {
            ui.list.append(el("div", "messages-section-title", title));

            if (!items.length) {
                ui.list.append(
                    el("p", "messages-empty", "No conversations yet.")
                );
                return;
            }

            items.forEach(conversation => {
                const name = conversationDisplayName(conversation);

                const item = button(
                    "",
                    "message-conversation",
                    () => openConversation(conversation)
                );

                item.append(el(
                    "div",
                    "message-avatar",
                    name.charAt(0).toUpperCase()
                ));

                const info = el("div", "message-conversation-info");

                info.append(el("strong", "", name));

                if (conversation.conversation_type === "direct") {
                    const contact = conversationContacts.get(
                        conversation.conversation_id
                    );

                    if (contact) {
                        info.append(presenceLabel(contact.friend_id));
                    }
                }

                info.append(el(
                    "div",
                    "message-preview",
                    conversation.last_message || "No messages yet"
                ));

                item.append(info);

                if (Number(conversation.unread_count) > 0) {
                    item.append(el(
                        "span",
                        "message-unread",
                        String(conversation.unread_count)
                    ));
                }

                ui.list.append(item);
            });
        }

        addSection("DIRECT MESSAGES", direct);
        addSection("GROUP CHATS", groups);
    }

    async function openConversation(conversation) {
        activeConversation = conversation;
        currentConversation = conversation.conversation_id;

        ui.chatTitle.textContent = conversationDisplayName(conversation);

        ui.settingsButton.hidden =
            conversation.conversation_type !== "group";

        ui.chat.classList.add("open");

        // Clear the previous conversation only when switching chats.
        ui.history.replaceChildren(
            el("p", "messages-empty", "Loading messages...")
        );

        await loadMessages();
        ui.input.focus();
    }

    // ==========================================
    // MESSAGE DELETION
    // ==========================================

    async function deleteMessageForMe(messageId) {
        closeMessageMenus();

        try {
            const { error } = await client.rpc(
                "delete_message_for_me",
                {
                    p_message_id: messageId
                }
            );

            if (error) throw error;

            await loadMessages();
            await loadConversations();
        } catch (error) {
            alert("Could not delete message: " + error.message);
        }
    }

    async function deleteMessageForEveryone(messageId) {
        closeMessageMenus();

        const confirmed = confirm(
            "Delete this message for everyone? It will disappear for all participants."
        );

        if (!confirmed) return;

        try {
            const { data, error } = await client.rpc(
                "delete_message_for_everyone",
                {
                    p_message_id: messageId
                }
            );

            if (error) throw error;

            if (data === false) {
                throw new Error(
                    "You can only delete your own messages, or the message has already been deleted."
                );
            }

            await loadMessages();
            await loadConversations();
        } catch (error) {
            alert("Could not delete message: " + error.message);
        }
    }

    function createMessageDeleteMenu(message) {
        const container = el("div", "message-delete-container");

        const toggle = button("⋯", "message-delete-toggle", event => {
            event.stopPropagation();

            const wasHidden = menu.hidden;
            closeMessageMenus();

            menu.hidden = !wasHidden;
            toggle.setAttribute("aria-expanded", String(!menu.hidden));
        });

        toggle.setAttribute("aria-label", "Message options");
        toggle.setAttribute("aria-expanded", "false");

        const menu = el("div", "message-delete-menu");
        menu.hidden = true;

        const deleteForMe = button(
            "Delete for me",
            "message-delete-option",
            () => deleteMessageForMe(message.message_id)
        );

        menu.append(deleteForMe);

        if (message.sender_id === currentUser.id) {
            const deleteForEveryone = button(
                "Delete for everyone",
                "message-delete-option danger",
                () => deleteMessageForEveryone(message.message_id)
            );

            menu.append(deleteForEveryone);
        }

        container.append(toggle, menu);

        return container;
    }

    // CREATE ONE MESSAGE ELEMENT
    function renderSingleMessage(message) {
        const mine = message.sender_id === currentUser.id;

        const bubble = el(
            "div",
            mine ? "message-bubble mine" : "message-bubble"
        );

        bubble.dataset.messageId = String(message.message_id);

        const usernameColour = safeAppearanceColour(
            message.username_colour
        );

        const badgeColour = safeAppearanceColour(
            message.badge_colour
        );

        const profileFont = safeAppearanceFont(
            message.profile_font
        );

        const sender = el(
            "div",
            "message-sender",
            message.sender_username || "Student"
        );

        sender.style.color = usernameColour;
        sender.style.fontFamily = profileFont;
        sender.style.fontWeight = "bold";

        let badge = null;

        if (message.sender_role === "owner") {
            badge = el("span", "badge owner", "♛ OWNER");
        } else if (message.sender_role === "admin") {
            badge = el("span", "badge admin", "✦ ADMIN");
        } else if (message.sender_role === "helper") {
            badge = el("span", "badge helper", "♢ HELPER");
        }

        if (badge) {
            badge.style.backgroundColor = badgeColour;
            badge.style.color = "#111";
            badge.style.fontFamily = profileFont;
            badge.style.display = "inline-block";
            badge.style.marginLeft = "6px";
            badge.style.padding = "2px 6px";
            badge.style.borderRadius = "6px";
            badge.style.fontSize = "11px";

            sender.append(badge);
        }

        bubble.append(sender);

        const content = el("div", "", message.content || "");
        content.style.fontFamily = profileFont;

        bubble.append(content);

        const time = new Date(message.created_at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });

        bubble.append(el("div", "message-time", time));
        bubble.append(createMessageDeleteMenu(message));

        return bubble;
    }

    // LOAD AND DISPLAY MESSAGES
    // Existing message elements are kept in the DOM during automatic refresh.
    async function loadMessages(silent = false, refreshList = true) {
        if (!currentConversation || !currentUser) return;

        const requestedConversation = currentConversation;

        const { data, error } = await client.rpc(
            "get_conversation_messages_v2",
            {
                p_conversation_id: requestedConversation
            }
        );

        if (requestedConversation !== currentConversation) return;

        if (error) {
            console.error("Could not load messages:", error.message);

            if (!silent) {
                ui.history.replaceChildren(
                    el("p", "messages-empty", "Could not load messages.")
                );
            }

            return;
        }

        const messages = Array.isArray(data) ? data : [];

        const visibleMessages = messages.filter(message =>
            !message.is_deleted
        );

        const history = ui.history;

        const wasNearBottom =
            history.scrollHeight -
            history.scrollTop -
            history.clientHeight < 100;

        const previousScrollTop = history.scrollTop;
        const previousScrollHeight = history.scrollHeight;

        // Find existing message elements without rebuilding them.
        const existingMessages = new Map();

        history.querySelectorAll("[data-message-id]").forEach(element => {
            existingMessages.set(element.dataset.messageId, element);
        });

        const newMessageIds = new Set(
            visibleMessages.map(message => String(message.message_id))
        );

        // Remove messages that were deleted.
        existingMessages.forEach((element, id) => {
            if (!newMessageIds.has(id)) {
                element.remove();
            }
        });

        // Remove the empty-state message if messages now exist.
        history.querySelectorAll(".messages-empty").forEach(element => {
            element.remove();
        });

        if (!visibleMessages.length) {
            if (!history.querySelector(".messages-empty")) {
                history.append(
                    el("p", "messages-empty", "Start the conversation!")
                );
            }

            if (refreshList) await loadConversations();
            return;
        }

        // Only append genuinely new messages.
        for (const message of visibleMessages) {
            if (requestedConversation !== currentConversation) return;

            const id = String(message.message_id);

            if (existingMessages.has(id)) {
                continue;
            }

            const bubble = renderSingleMessage(message);
            history.append(bubble);

            // Mark incoming messages as read without delaying rendering.
            if (message.sender_id !== currentUser.id) {
                client.rpc("mark_message_read", {
                    p_message_id: message.message_id
                }).then(({ error }) => {
                    if (error) {
                        console.error(
                            "Could not mark message as read:",
                            error.message
                        );
                    }
                });
            }
        }

        if (requestedConversation !== currentConversation) return;

        // Preserve the user's scroll position.
        if (!silent || wasNearBottom) {
            history.scrollTop = history.scrollHeight;
        } else {
            const heightDifference =
                history.scrollHeight - previousScrollHeight;

            history.scrollTop = previousScrollTop + heightDifference;
        }

        if (refreshList) {
            await loadConversations();
        }
    }

    async function sendMessage(event) {
        event.preventDefault();

        if (!currentConversation) return;

        const content = ui.input.value.trim();

        if (!content) return;

        ui.input.disabled = true;

        try {
            const { error } = await client.rpc("send_message", {
                p_conversation_id: currentConversation,
                p_content: content
            });

            if (error) throw error;

            ui.input.value = "";
            await loadMessages();
        } catch (error) {
            alert(error.message || "Could not send message.");
        } finally {
            ui.input.disabled = false;
        }
    }

    // GROUP MANAGEMENT
    function closeManagePopup() {
        ui.manageOverlay.hidden = true;
    }

    async function openManagePopup() {
        if (!activeConversation ||
            activeConversation.conversation_type !== "group") return;

        ui.manageOverlay.hidden = false;
        ui.manageName.value = activeConversation.group_name || "";

        await loadGroupMembers();
        await loadFriends();
        renderAddFriends();
    }

    async function loadGroupMembers() {
        ui.memberList.replaceChildren(
            el("p", "messages-empty", "Loading members...")
        );

        const { data, error } = await client.rpc("get_group_members", {
            p_conversation_id: currentConversation
        });

        if (error) {
            console.error("Could not load group members:", error.message);

            ui.memberList.replaceChildren(
                el("p", "messages-empty", "Could not load members.")
            );
            return;
        }

        groupMembers = data || [];

        isGroupOwner = groupMembers.some(member =>
            member.user_id === currentUser.id && member.is_owner
        );

        ui.memberList.replaceChildren();

        groupMembers.forEach(member => {
            const row = el("div", "messages-friend");

            const name = el(
                "span",
                "",
                (member.username || "Student") +
                (member.is_owner ? " 👑 Owner" : "")
            );

            row.append(name);

            if (isGroupOwner && !member.is_owner) {
                row.append(button(
                    "Remove",
                    "messages-member-remove",
                    async () => {
                        if (!confirm(
                            `Remove ${member.username || "this member"} from the group?`
                        )) return;

                        const { error: removeError } = await client.rpc(
                            "remove_group_member",
                            {
                                p_conversation_id: currentConversation,
                                p_user_id: member.user_id
                            }
                        );

                        if (removeError) {
                            alert(
                                "Could not remove member: " +
                                removeError.message
                            );
                            return;
                        }

                        await loadGroupMembers();
                        await loadConversations();
                    }
                ));
            }

            ui.memberList.append(row);
        });

        ui.manageName.disabled = !isGroupOwner;
        ui.manageName.style.display = isGroupOwner ? "" : "none";

        ui.manageName.previousElementSibling.style.display =
            isGroupOwner ? "" : "none";

        ui.manageName.nextElementSibling.style.display =
            isGroupOwner ? "" : "none";
    }

    function renderAddFriends(filter = "") {
        ui.addList.replaceChildren();

        if (!isGroupOwner) {
            ui.addList.append(
                el("p", "messages-empty", "Only the group owner can add members.")
            );

            ui.addSearch.hidden = true;
            return;
        }

        ui.addSearch.hidden = false;

        const existingIds = new Set(
            groupMembers.map(member => member.user_id)
        );

        const available = friends.filter(friend =>
            !existingIds.has(friend.friend_id) &&
            (friend.username || "").toLowerCase().includes(filter.toLowerCase())
        );

        if (!available.length) {
            ui.addList.append(
                el("p", "messages-empty", "No friends available to add.")
            );
            return;
        }

        available.forEach(friend => {
            const item = button(
                "",
                "messages-friend",
                async () => {
                    const { error } = await client.rpc("add_group_member", {
                        p_conversation_id: currentConversation,
                        p_user_id: friend.friend_id
                    });

                    if (error) {
                        alert("Could not add friend: " + error.message);
                        return;
                    }

                    await loadGroupMembers();
                    await loadConversations();
                }
            );

            item.append(el("span", "", friend.username || "Student"));
            item.append(presenceLabel(friend.friend_id));

            ui.addList.append(item);
        });
    }

    async function renameGroup() {
        if (!isGroupOwner) return;

        const name = ui.manageName.value.trim();

        if (name.length < 2 || name.length > 50) {
            alert("Group name must be between 2 and 50 characters.");
            return;
        }

        const { error } = await client.rpc("rename_group_conversation", {
            p_conversation_id: currentConversation,
            p_new_name: name
        });

        if (error) {
            alert("Could not rename group: " + error.message);
            return;
        }

        activeConversation.group_name = name;
        ui.chatTitle.textContent = name;

        await loadConversations();
        closeManagePopup();
    }

    async function leaveGroup() {
        if (!confirm("Are you sure you want to leave this group?")) return;

        const { error } = await client.rpc("leave_group_conversation", {
            p_conversation_id: currentConversation
        });

        if (error) {
            alert("Could not leave group: " + error.message);
            return;
        }

        closeManagePopup();
        ui.chat.classList.remove("open");

        currentConversation = null;
        activeConversation = null;

        await loadConversations();
    }

    async function start() {
        if (!(await loadUser())) {
            console.error("Messages: no logged-in user found.");
            window.studentHubMessagesLoaded = false;
            return;
        }

        createInterface();
        startPresenceHeartbeat();
        startAutomaticRefresh();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();

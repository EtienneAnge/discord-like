<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session'
import { errorMessage } from '../composables/api'
import { isUuid, useCommunities, type Community } from '../composables/useCommunities'
import { useMembers } from '../composables/useMembers'
import { useMessages } from '../composables/useMessages'
import CommunityList from '../components/CommunityList.vue'
import ChannelList from '../components/ChannelList.vue'
import CommunityDialog from '../components/CommunityDialog.vue'
import MemberList from '../components/MemberList.vue'
import MessageList from '../components/MessageList.vue'
import MessageForm from '../components/MessageForm.vue'
import NotFound from '../components/NotFound.vue'
import ChannelHeader from '../components/ChannelHeader.vue'
import UserBadge from '../components/UserBadge.vue'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const communityId = computed(() =>
  isUuid(route.params.communityId) ? route.params.communityId : '',
)
const channelId = computed(() => (isUuid(route.params.channelId) ? route.params.channelId : ''))

const {
  communities,
  channels,
  error,
  communitiesLoaded,
  channelsLoaded,
  channelsLoading,
  loadCommunities,
  createCommunity,
  joinCommunity,
  leaveCommunity,
  renameCommunity,
  deleteCommunity,
  forgetCommunity,
  createChannel,
  renameChannel,
  deleteChannel,
  forgetChannel,
} = useCommunities(communityId)
const {
  members,
  error: membersError,
  loading: membersLoading,
  ensureMembers,
} = useMembers(communityId)
const {
  messages,
  error: messagesError,
  loading: messagesLoading,
  hasOlder,
  reconnecting,
  loadOlder,
  send,
  edit,
  remove,
} = useMessages(channelId)

const authors = computed(() => new Map(members.value.map((member) => [member.id, member])))

// Someone who joined after the page was opened may write: get their name
watch([messages, membersLoading], () => ensureMembers(messages.value.map((m) => m.authorId)))

const community = computed(() => communities.value.find((c) => c.id === communityId.value))
const channel = computed(() => channels.value.find((c) => c.id === channelId.value))
const isOwner = computed(() => community.value?.ownerId === session.userId)

// An id in the URL that is malformed, deleted, or of a community the user is not in
const communityMissing = computed(
  () => !!route.params.communityId && communitiesLoaded.value && !community.value,
)
const channelMissing = computed(
  () => !!community.value && !!route.params.channelId && channelsLoaded.value && !channel.value,
)
const notFound = computed(() => communityMissing.value || channelMissing.value)

const dialog = ref<InstanceType<typeof CommunityDialog>>()

function openCommunity(target: Community) {
  router.push({ name: 'chat', params: { communityId: target.id } })
}

async function createAndOpenChannel(name: string) {
  const created = await createChannel(name)
  router.push({ name: 'chat', params: { communityId: created.communityId, channelId: created.id } })
}

// Leaving and deleting both end with the open community gone
async function closeCommunity(action: (id: string) => Promise<unknown>) {
  const id = communityId.value
  await action(id)
  // Move to another community first: removing it from the list while it is still open
  // would show "not found" for a moment
  const next = communities.value.find((c) => c.id !== id)
  await router.push({ name: 'chat', params: { communityId: next?.id } })
  forgetCommunity(id)
}

const leaveAndMoveOn = () => closeCommunity(leaveCommunity)
const deleteAndMoveOn = () => closeCommunity(deleteCommunity)
const renameOpenCommunity = (name: string) => renameCommunity(communityId.value, name)

const renameOpenChannel = (name: string) => renameChannel(channelId.value, name)

async function deleteAndClose() {
  const id = channelId.value
  await deleteChannel(id)
  // Same order as when leaving a community: close the channel, then drop it from the list
  await router.push({ name: 'chat', params: { communityId: communityId.value } })
  forgetChannel(id)
}

async function disconnect() {
  await session.logout()
  router.push('/login')
}

// Without a community in the URL, open the first one
watch(communities, (list) => {
  if (!route.params.communityId && list[0])
    router.replace({ name: 'chat', params: { communityId: list[0].id } })
})

onMounted(async () => {
  try {
    if (!(await session.loadProfile())) return disconnect()
  } catch (e) {
    // Network failure: without this, "loading" would stay on screen forever
    error.value = errorMessage(e)
    return
  }
  await loadCommunities()
})
</script>

<template>
  <div class="page" :class="{ 'in-channel': channel || notFound }">
    <CommunityList
      class="communities"
      :communities="communities"
      :selected-id="communityId"
      @add="dialog?.open()"
    />

    <ChannelList
      v-if="community"
      class="channels"
      :community="community"
      :channels="channels"
      :channels-loading="channelsLoading"
      :selected-id="channelId"
      :is-owner="isOwner"
      :create="createAndOpenChannel"
      :leave="leaveAndMoveOn"
      :rename="renameOpenCommunity"
      :remove="deleteAndMoveOn"
    />
    <div v-else class="channels empty">
      <p v-if="!communitiesLoaded && !error" role="status">Chargement…</p>
      <p v-else-if="communitiesLoaded">Crée ou rejoins une communauté avec le bouton +.</p>
    </div>

    <main>
      <NotFound
        v-if="communityMissing"
        title="Communauté introuvable"
        text="Elle n'existe pas, a été supprimée, ou tu n'en es pas membre."
        :back="{ name: 'chat' }"
        back-label="Retour à mes communautés"
      />
      <NotFound
        v-else-if="channelMissing"
        title="Salon introuvable"
        text="Ce salon n'existe pas ou a été supprimé."
        :back="{ name: 'chat', params: { communityId } }"
        back-label="Retour aux salons"
      />
      <ChannelHeader
        v-else-if="channel"
        :channel="channel"
        :is-owner="isOwner"
        :rename="renameOpenChannel"
        :remove="deleteAndClose"
      />
      <p v-else-if="channelsLoaded || (communitiesLoaded && !community)" class="hint">
        Bienvenue {{ session.username }}, choisis un salon.
      </p>
      <p v-if="error || (!notFound && (membersError || messagesError))" role="alert">
        {{ error || membersError || messagesError }}
      </p>

      <template v-if="channel">
        <!-- Connexion temps réel coupée : les messages s'affichent, mais plus en direct -->
        <p v-if="reconnecting" class="reconnecting" role="status">
          Reconnexion… Les nouveaux messages arriveront dès le retour de la connexion.
        </p>
        <MessageList
          :messages="messages"
          :authors="authors"
          :current-user-id="session.userId"
          :has-older="hasOlder"
          :loading="messagesLoading"
          :edit="edit"
          :remove="remove"
          @load-older="loadOlder"
        />
        <MessageForm
          :key="channel.id"
          :label="`Message dans # ${channel.name}`"
          :placeholder="`Écrire dans # ${channel.name}`"
          submit-label="Envoyer"
          :submit="send"
        />
      </template>
    </main>

    <UserBadge
      class="badge"
      :username="session.username"
      :avatar-url="session.avatarUrl"
      @logout="disconnect"
    />

    <MemberList class="members" :members="members" :loading="membersLoading" />

    <CommunityDialog
      ref="dialog"
      :create="createCommunity"
      :join="joinCommunity"
      @done="openCommunity"
    />
  </div>
</template>

<style scoped>
.page {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-columns: 4.5rem 12rem 1fr 14rem;
  grid-template-rows: 1fr auto;
  grid-template-areas:
    'communities channels main members'
    'badge badge main members';
}

.communities {
  grid-area: communities;
}

.channels {
  grid-area: channels;
}

.badge {
  grid-area: badge;
}

.members {
  grid-area: members;
}

main {
  grid-area: main;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
  padding: 1rem;
  overflow: hidden;
}

.hint,
.empty {
  opacity: 0.8;
}

.reconnecting {
  margin: 0;
  font-size: 0.875rem;
  opacity: 0.8;
}

.empty {
  padding: 1rem 0.75rem;
  border-right: 1px solid var(--color-border);
}

/* Phone: community + channel lists first, then the channel full screen */
@media (max-width: 600px) {
  .page {
    grid-template-columns: 4.5rem 1fr;
    grid-template-areas:
      'communities channels'
      'badge badge';
  }

  main {
    display: none;
  }

  .page.in-channel {
    grid-template-rows: 1fr;
    grid-template-areas: 'main main';
  }

  .in-channel main {
    display: flex;
  }

  .in-channel .communities,
  .in-channel .channels,
  .in-channel .badge {
    display: none;
  }
}
</style>

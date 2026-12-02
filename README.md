# Discord like web app (Micro-service and frontend project)

## Frontend
### Start
To start dev runtime : 
```bash
cd frontend
npm install
npm run dev
```


## Backend


## TODO

### Backend

#### Essential
- Sign up, log in, log out (JWT)
- Basic user profile (username, avatar)
- Create, join (with an invite code) and leave a community
- Simple roles: owner, admin, member
- Create, edit and delete text channels
- Send, edit and delete messages
- Message history with pagination
- Real-time updates with WebSocket
- Split into services (auth, community, messaging, real-time)
- Docker Compose, config with env variables, database migrations
- Health check endpoints, logs, error handling
- API docs (OpenAPI), tests, a clear README

#### Secondary
- Scaling: multiple WebSocket servers (Redis or NATS), message queue, database sharding
- High availability: database replicas, load balancer
- Monitoring: tracing, metrics, alerts
- Rate limiting and anti-spam
- Private messages (DMs)
- File and image uploads
- Reactions, threads, mentions
- Online status and "is typing"
- Push notifications
- Message search
- Moderation and detailed permissions
- Login with Google
- Voice and video calls

### Frontend
#### Essential

- Login and register pages, protected routes
- Community list, then channel list, then messages
- Send, edit and delete messages
- Load older messages on scroll
- Create or join a community, create a channel
- Member list
- Live updates without reloading (WebSocket)
- Dark and light themes
- Responsive (works on mobile and desktop)
- Accessible (keyboard, contrast, ARIA)
- 404 page and "access denied" page
- Error handling: show errors, never crash
- Loading states, automatic WebSocket reconnection
- Reusable components, easy to install

#### Secondary
- Edit profile and avatar
- Private messages
- Reactions, mentions, Markdown
- Online status and "is typing"
- Browser notifications, unread counters
- Send images and files
- Multiple languages, offline mode

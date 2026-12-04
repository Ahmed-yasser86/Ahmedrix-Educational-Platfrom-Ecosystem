# Ahmedrix Educational Platform Ecosystem

Ahmedrix Educational Platform Ecosystem is a multi-service educational platform that combines an ASP.NET Core web application with real-time chat, live streaming, HLS delivery, and one-to-one video communication. The repository is orchestrated with Docker Compose and includes SQL Server persistence, Redis-backed messaging, and HAProxy-based load balancing.

- **Repository**: [Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem](https://github.com/Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem.git)
- **Local clone path (this guide)**: `C:\CodingProject\Ahmedrix-Educational-Platfrom-Ecosystem`

## Overview

The platform is structured as a set of containerized services. The main .NET application handles core web/API functionality and data persistence, while dedicated services provide chat, media ingest, transcoding, HLS delivery, and WebRTC signaling.

## Key Features

- **ASP.NET Core 9 MVC application**: Main C# application (`dotnet-api`) with Entity Framework Core, ASP.NET Core Identity, and SQL Server integration.
- **Real-time chat**: Node.js/Socket.IO chat service deployed as three application instances behind HAProxy, with Redis as the backplane.
- **Chat persistence and sync**: Chat messages are synchronized to the .NET API; the application includes idempotent chat sync handling and background outbox processing.
- **Live streaming pipeline**: Node Media Server cluster for RTMP ingest and media APIs, HAProxy video load balancer, video bridge, FFmpeg-based HLS transcoding, and Nginx HLS delivery.
- **One-to-one video calls**: WebRTC signaling service with room-based signaling, token-based join support, and server-side 1-to-1 room capacity enforcement (maximum two participants per room), with Coturn for TURN/STUN.
- **Containerized deployment**: Docker Compose configuration with service dependencies, health checks, networks, volumes, and exposed ports.
- **Operational scripts**: PowerShell scripts under `scripts/` for startup, database workflows, and smoke/E2E checks.

## Architecture and Services

| Service | Container | Port(s) | Purpose |
|---|---|---:|---|
| `db` | `sql_server_container` | `1433:1433` | Microsoft SQL Server 2022 database used by the main application. |
| `dotnet-api` | `dotnet_backend` | `5076:5076` | Main ASP.NET Core 9 MVC/C# application and API endpoints. |
| `redis-server` | `chat_redis` | Internal | Redis backplane for chat service coordination. |
| `chat-app-1` | `chat-service-app-1` | Internal (`3141`) | Chat application instance. |
| `chat-app-2` | `chat-service-app-2` | Internal (`3141`) | Chat application instance. |
| `chat-app-3` | `chat-service-app-3` | Internal (`3141`) | Chat application instance. |
| `chat-lb` | `chat_lb` | `54321:9999` | HAProxy load balancer for chat WebSocket traffic. |
| `video-bridge` | `video_bridge` | `3001:3001` | Node.js bridge service for stream coordination. |
| `nms-server1` | `nms_server1` | `1936:1936`, `8001:8001` | Node Media Server instance (RTMP ingest / HTTP API). |
| `nms-server2` | `nms_server2` | `1937:1937`, `8002:8002` | Node Media Server instance (RTMP ingest / HTTP API). |
| `nms-server3` | `nms_server3` | `1938:1938`, `8003:8003` | Node Media Server instance (RTMP ingest / HTTP API). |
| `video-lb` | `video_lb` | `20000:20000`, `127.0.0.1:8405:8405` | HAProxy load balancer for video/NMS traffic. |
| `hls-transcoder` | `hls_transcoder` | Internal | FFmpeg-based transcoder that polls media nodes and generates HLS output. |
| `hls-nginx` | `hls_nginx` | `8088:8088` | Nginx service for serving generated HLS content. |
| `webrtc-proto` | `webrtc_proto_app` | `8448:3000` | WebRTC signaling service for one-to-one video sessions. |
| `coturn` | `chat_turn` | `3478:3478/tcp`, `3478:3478/udp` | Coturn TURN/STUN server for WebRTC connectivity. |

## Tech Stack

| Component | Technology | Purpose |
|---|---|---|
| Core backend | ASP.NET Core 9 (C#), MVC, ASP.NET Core Identity, MediatR | Main web application, API endpoints, and business logic |
| Database | Microsoft SQL Server 2022, Entity Framework Core | Persistent storage and schema/migration management |
| Messaging hub | Redis, WebSockets | Pub/Sub backplane for real-time chat synchronization |
| Chat service | Node.js, Socket.IO | Distributed chat application instances |
| Media servers | Node Media Server | RTMP ingest and media APIs |
| Video bridge | Node.js | Stream coordination between streaming services |
| Load balancing | HAProxy | Traffic distribution for chat and video workloads |
| Real-time media | WebRTC, Coturn | Peer-to-peer one-to-one video sessions with TURN/STUN support |
| Infrastructure | Docker, Docker Compose, PowerShell scripts | Containerization, orchestration, and operational scripts |

## Project Structure

```text
.
├── Areas/                          # ASP.NET Core areas (Admin, Identity, etc.)
├── Controllers/                    # MVC/API controllers
├── Data/                           # Data access and EF Core context
├── Entities/                       # Domain entities
├── Infrastructure/                 # Infrastructure/application wiring
├── Interfaces/                     # Service abstractions
├── Migrations/                     # EF Core migrations
├── Models/                         # View models, DTOs, requests
├── Services/                       # Business/application services
├── Views/                          # MVC views
├── Workers/                        # Background workers
├── wwwroot/                        # Static web assets
├── chat-service/                   # Node.js chat service, HAProxy config, tests
├── video-streaming-servers/        # NMS servers, HAProxy, HLS transcoder/nginx
├── webrtc-video-platform/          # WebRTC signaling server, client, tests
├── scripts/                        # PowerShell startup/smoke/DB scripts
├── tests/                          # .NET test projects
├── docker-compose.yml              # Multi-service orchestration
├── Dockerfile                      # Main .NET application container build
├── OnlineCoursesPlatform.sln       # Solution file
└── .env.example                    # Environment variable template
```

## System Architecture

# 5. System at a Glance

```
+-------------------------------------------------------------+
|                    WHAT I BUILT                              |
+-------------------------------------------------------------+
|                                                              |
|   One .NET API that controls everything                    |
|  Chat Three chat servers so messages never lag                 |
|  Video Three video servers so thousands can watch               |
|   One signaling server for one-on-one video calls          |
|  Redis Redis to help chat servers talk to each other            |
|  LB Traffic cops (HAProxy) so no server gets too busy        |
|  DB SQL Server that only the API talks to                     |
|                                                              |
|  All running in Docker containers  -  start everything with:   |
|  > docker-compose up                                         |
|                                                              |
+-------------------------------------------------------------+
```

---

# 6. Architecture Philosophy

**"Centralize control, distribute the work, keep it simple."**

| Principle | What It Means |
|-----------|---------------|
| **Single Source of Truth** | Only the .NET API writes to the database. Everyone else asks the API. |
| **Stateless Workers** | Chat and video servers can crash. Just restart them  -  no data lost. |
| **Horizontal Scaling** | More users? Add more chat servers. Add more video servers. Done. |
| **Infrastructure as Code** | Everything is in Docker. One file describes the whole system. |
| **Loose Coupling** | If chat breaks, video still works. If video breaks, chat still works. |

---

# 7. How Everything Connects

```mermaid
flowchart TB
    User["User Student or Teacher"]
    
    subgraph Core[" The Brain (.NET API)"]
        API[".NET API<br/>The Boss"]
        DB[("SQL Server<br/>The Memory")]
    end
    
    subgraph Chat["Chat Chat System"]
        ChatLB["LB Chat Traffic Cop"]
        Nodes["Chat Node Chat Workers (3 servers)"]
        Redis["Redis Redis Messenger"]
    end
    
    subgraph Video["Video Video System"]
        VideoLB["LB Video Traffic Cop"]
        Streamers["NMS Video Workers (3 servers)"]
        Bridge["Bridge Stream Manager"]
    end
    
    subgraph Interactive[" One-on-One Video Calls"]
        WebRTC["WebRTC Signaling Server<br/>Teacher-Student Only"]
    end
    
    %% Connections
    User --> ChatLB
    User --> VideoLB
    User --> API
    User --> WebRTC
    
    ChatLB --> Nodes
    Nodes <--> Redis
    Nodes --> API
    
    VideoLB --> Streamers
    Bridge --- Streamers
    Streamers --> API
    
    WebRTC --> API
    API --> DB
```

**Simple explanation:**
- The **.NET API** is the boss  -  only it talks to the database
- **Chat workers** handle messages but ask the boss to save them
- **Video workers** stream to students but check with the boss who can watch
- **Redis** helps chat workers talk to each other
- **Traffic cops** make sure no worker gets overwhelmed
- **WebRTC server** helps set up one-on-one calls between teacher and student only

---

## Load Balancing and Traffic Orchestration

The system uses multiple Load Balancing layers to reduce bottlenecks and improve availability. Each layer is designed for its specific job.

## 2.1 Chat Service Load Balancer

**Handles:** WebSocket connections for real-time messaging

```mermaid
flowchart LR
    Client["User User"] --> LB["LB HAProxy Chat LB"]
    
    LB --> Node1["Chat Node Chat Node Alpha"]
    LB --> Node2["Chat Node Chat Node Beta"]
    LB --> Node3["Chat Node Chat Node Gamma"]
    
    Node1 <--> Redis["Redis Redis Backplane"]
    Node2 <--> Redis
    Node3 <--> Redis
```

**How it works:**
- Client connects -> HAProxy assigns them to a specific chat node
- **Sticky Sessions (IP Hash)** ensure the client stays connected to the same node
- If the person they're messaging is on a different node, **Redis Backplane** routes the message across the cluster
- All messages are saved to the .NET API for persistence

**Why this matters:** Users stay connected to the same server, but Redis ensures everyone sees all messages anyway.

## 2.2 Video Streaming Load Balancer

**Handles:** RTMP ingest (teacher streaming) and playback (students watching)

```mermaid
flowchart TB
    Teacher["Teacher Teacher"] --> VideoLB["LB HAProxy Video LB"]
    
    VideoLB --> NMS1["NMS NMS Node 1"]
    VideoLB --> NMS2["NMS NMS Node 2"]
    VideoLB --> NMS3["NMS NMS Node 3"]
    
    NMS1 --> Students1["Students Students on Node 1"]
    NMS2 --> Students2["Students Students on Node 2"]
    NMS3 --> Students3["Students Students on Node 3"]
    
    Health["Health Health Checks<br/>Every 5 seconds"] -.-> NMS1
    Health -.-> NMS2
    Health -.-> NMS3
```

**How it works:**
- Teacher streams -> HAProxy sends them to the least busy NMS node
- Students connect -> HAProxy sends them to the node with lowest CPU/bandwidth usage
- **Active Health Checks** run every 5 seconds
- If a node fails -> Traffic reroutes to healthy nodes in milliseconds

**Why this matters:** Students always get the best available server. If a server dies, they barely notice the switch.

## 2.3 Load Balancer Summary

| Load Balancer | Type | Strategy | What It Handles |
|---------------|------|----------|-----------------|
| **Chat LB** | HAProxy | Sticky Sessions (IP Hash) | WebSocket connections, chat messages |
| **Video LB** | HAProxy | Least Connections | RTMP ingest |

**Why this matters for a solo developer:** Each load balancer is simple, focused, and does one job well. If something breaks, I know exactly which piece to look at. No magic, no mystery  -  just solid engineering I can maintain alone.

---

# 8. Core Modules

## 8.1 The .NET MVC  -  The Brain

This is the most important part. Everything goes through here.

```mermaid
flowchart TB
    subgraph Incoming["Who Talks to the API"]
        Users["User Users logging in"]
        Chat["Chat Chat servers saving messages"]
        Video["Video Video servers checking permissions"]
        WebRTC["WebRTC Call server creating rooms"]
    end
    
    subgraph API["The API (.NET)"]
        Check["Check Check if allowed"]
        Logic["Logic Business logic"]
        Save["Save Save to database"]
    end
    
    subgraph Outgoing["What the API Does"]
        Response["Allowed OK or Denied Denied"]
        Events["Email Send emails<br/>Notification Send notifications"]
    end
    
    Incoming --> API
    API --> Outgoing
```

**What it does:**
- Checks if users are allowed to do things
- Saves everything to the database
- Sends emails when people sign up
- Is the **only** thing that touches the database

## 8.2 The Chat System

Three chat servers working together so messages never get lost.

```mermaid
flowchart LR
    User["User User"] --> LB["LB Traffic Cop<br/>Picks least busy server"]
    
    LB --> Server1["Chat Node Chat Server 1"]
    LB --> Server2["Chat Node Chat Server 2"]
    LB --> Server3["Chat Node Chat Server 3"]
    
    Server1 <--> Redis["Redis Redis<br/>Shares messages"]
    Server2 <--> Redis
    Server3 <--> Redis
    
    Server1 --> API[" .NET API<br/>Saves messages forever"]
    Server2 --> API
    Server3 --> API
```

**Why three servers?** If one crashes, chat keeps working. If we get more users, I can add more servers.

**Why Redis?** So users on Server 1 can talk to users on Server 3. Redis shares messages between all servers instantly.


## Video Project Demo & Walkthrough
## 8.3 The Video Streaming System

Three video servers so thousands of students can watch at once.

```mermaid
flowchart TB
    Teacher["Teacher Teacher"] --> LB["LB Video Traffic Cop"]
    
    LB --> Worker1["NMS Video Server 1"]
    LB --> Worker2["NMS Video Server 2"]
    LB --> Worker3["NMS Video Server 3"]
    
    Worker1 --> Students1["Students 300 Students"]
    Worker2 --> Students2["Students 300 Students"]
    Worker3 --> Students3["Students 300 Students"]
    
    Bridge["Bridge Manager<br/>Watches everyone"] --- Worker1
    Bridge --- Worker2
    Bridge --- Worker3
```

**Why three servers?** Each server can handle about 300 students. Three servers = 900 students. Need more? Add more servers.

**What's the Bridge?** It watches all servers and helps balance the load. If one server gets too busy, the Bridge can send new streams to others.

## 8.4 The WebRTC System  -  One-on-One Video

For private one-on-one video calls between a teacher and a student. No groups, no extra participants  -  just teacher and student.

```mermaid
flowchart LR
    subgraph Clients
        Teacher["Teacher Teacher"]
        Student["Student Student"]
    end
    
    subgraph Signaling
        Signal["WebRTC Signaling Server<br/>Only helps them connect"]
    end
    
    Teacher <--> Signal
    Student <--> Signal
    
    Teacher <-.-> Student
```

**How it works:**
1. Teacher requests a private session with a specific student
2. The signaling server helps them find each other
3. Once connected, video goes directly between them  -  no server needed
4. **No third person can join**  -  it's strictly one-on-one

**Why one-on-one only?** This is for private tutoring, office hours, and personal consultations. No group calls, no classrooms  -  just teacher and student.

---

# 9. Request Flows

## 9.1 What Happens When a Teacher Starts Streaming

```mermaid
sequenceDiagram
    participant Teacher
    participant LB as Traffic Cop
    participant Worker as Video Server
    participant API as The Boss (.NET)
    participant DB as Database

    Teacher->>LB: "I want to stream"
    LB->>Worker: "Server 1, handle this teacher"
    
    Worker->>API: "Teacher wants to stream. OK?"
    API->>DB: "Check if teacher is allowed"
    DB-->>API: "Yes, they're an instructor"
    API-->>Worker: "OK. Here's your stream key: abc123"
    
    Worker-->>Teacher: "Ready. Stream to me at rtmp://..."
    
    Note over Teacher,Worker: Teacher sends video
```

## 9.2 What Happens When a Student Watches

```mermaid
sequenceDiagram
    participant Student
    participant LB as Traffic Cop
    participant Worker as Video Server
    participant API as The Boss
    participant DB as Database

    Student->>LB: "I want to watch the stream"
    LB->>Worker: "Server 2, handle this student"
    
    Worker->>API: "Can this student watch?"
    API->>DB: "Check if they're enrolled"
    DB-->>API: "Yes, they paid for the course"
    API-->>Worker: "Yes, let them watch"
    
    Worker-->>Student: "Here's the video stream"
```

## 9.3 What Happens When Students Chat

```mermaid
sequenceDiagram
    participant Student1
    participant Student2
    participant LB as Chat Traffic Cop
    participant Server1 as Chat Server 1
    participant Server2 as Chat Server 2
    participant Redis
    participant API as The Boss

    Student1->>LB: "Hello everyone!"
    LB->>Server1: "Student1 connected to Server1"
    
    Server1->>Redis: "Tell everyone: Student1 said Hello"
    Redis-->>Server2: "Forward message to Server2"
    Server2-->>Student2: "Hello!"
    
    Server1->>API: "Boss, save this message"
    API->>API: "Saved to database"
```

## 9.4 What Happens During a One-on-One Video Call

```mermaid
sequenceDiagram
    participant Teacher
    participant Student
    participant Signal as Signaling Server
    participant API as The Boss

    Student->>API: "Request private session with Teacher"
    API->>API: "Verify teacher and student exist"
    API-->>Teacher: "Session created. Room ID: 123"
    API-->>Student: "Notification: Session requested"
    
    Teacher->>Signal: "I'm in room 123"
    Student->>Signal: "I want to join room 123"
    
    Signal-->>Teacher: "Student is connecting"
    Signal-->>Student: "Teacher is ready"
    
    Note over Teacher,Student: They exchange connection info through Signal
    
    Teacher-->>Student: Direct video/audio (no server!)
    
    Note over Teacher,Student: Nobody else can join  -  it's private
```

---

# 10. How Each Part Works Alone

## 10.1 Chat System  -  Simple View

```
                    +-----------------+
                    |   LB TRAFFIC COP  |
                    |   (HAProxy)       |
                    +--------+--------+
              +--------------+--------------+
              v              v              v
        +----------+  +----------+  +----------+
        | Chat Node Server1|  | Chat Node Server2|  | Chat Node Server3|
        | (Alpha)  |  | (Beta)   |  | (Gamma)  |
        +----+-----+  +----+-----+  +----+-----+
             +--------------+--------------+
                            v
                    +--------------+
                    |   Redis REDIS    |
                    |   (Messenger) |
                    +--------------+
```

## 10.2 Video System  -  Simple View

```
                    +-----------------+
                    |   LB TRAFFIC COP  |
                    |   (HAProxy)       |
                    +--------+--------+
              +--------------+--------------+
              v              v              v
        +----------+  +----------+  +----------+
        | Video Server1|  | Video Server2|  | Video Server3|
        |          |  |          |  |          |
        +----+-----+  +----+-----+  +----+-----+
             |             |             |
        +----v----+   +----v----+   +----v----+
        | 300     |   | 300     |   | 300     |
        | Students|   | Students|   | Students|
        +---------+   +---------+   +---------+
```

## 10.3 The .NET API  -  The Boss

```
                    +-------------------------+
                    |    WHO TALKS TO THE BOSS   |
                    +-------------------------+
                           v           v
              +------------------------------+
              |         THE BOSS              |
              |      (.NET API)               |
              |  "I decide who gets what"     |
              +------------------------------+
                    v           v           v
        +--------------+  +--------------+  +--------------+
        |  Allowed ALLOW    |  |  Denied DENY     |  |  Email SEND     |
        |  Access      |  |  Access      |  |  Email       |
        +--------------+  +--------------+  +--------------+
                           v
                    +--------------+
                    |    DB DATABASE |
                    |  (SQL Server) |
                    +--------------+
```

## 10.4 WebRTC System  -  One-on-One View

```
                    +-----------------+
                    |   THE BOSS (.NET) |
                    |  Creates rooms,  |
                    |  verifies users  |
                    +--------+--------+
                             |
                    +--------v--------+
                    |  SIGNALING SERVER |
                    |  Helps them find  |
                    |    each other     |
                    +--------+--------+
              +--------------+--------------+
              v                             v
        +----------+                   +----------+
        | TEACHER  |<--- Direct Video -->| STUDENT  |
        |          |       (P2P)        |          |
        +----------+                   +----------+

        Warning NO THIRD PERSON CAN JOIN Warning
```

---

# 11. What Each Component Does

| Component | What It Does | Why I Built It This Way |
|-----------|--------------|------------------------|
| **.NET API** | The only thing that touches the database. Checks permissions, saves data, handles logic. | One source of truth = no data corruption. If I need to fix something, I know exactly where to look. |
| **SQL Server** | Stores everything  -  users, courses, messages, stream records | Reliable. I've used it before. It doesn't lose data. |
| **Chat Servers (x3)** | Handle live messaging. Three of them so they don't get overwhelmed. | If one crashes, chat still works. Students don't even notice. |
| **Redis** | Shares messages between chat servers | Without it, users on different servers couldn't chat with each other. |
| **Chat Load Balancer** | Decides which chat server handles each user | Prevents any single server from getting too busy and slowing down. |
| **Video Servers (x3)** | Receive streams from teachers, send to students | More servers = more students can watch at the same time. |
| **Video Load Balancer** | Sends students to the least busy video server | Smooth playback for everyone. No buffering because one server is overloaded. |
| **Video Bridge** | Watches all video servers, helps manage streams | Like a supervisor making sure no server is struggling. |
| **WebRTC Server** | Just helps teachers and students find each other for one-on-one video calls | Actual video goes directly between them  -  saves my server bandwidth. **Strictly one-on-one  -  no groups.** |

---

# 12. Why This Architecture Works for One Developer

**I can fix anything** because I built everything. When something breaks at 2 AM, I know exactly where to look.

**I can scale what needs scaling** without touching the core. More chat users? Add another chat server. More viewers? Add another video server. The API doesn't care.

**I can sleep at night** knowing if one part fails, the rest keeps working. Chat can crash but video keeps streaming. Video server can die but chat keeps working.

**I can add features** without breaking existing ones. New feature? It just talks to the API like everything else.

**I can deploy everything** with one command: `docker-compose up`

**What I gave up for simplicity:**
- No Kubernetes (too complex for one person to manage)
- No microservice mesh (would take months to debug)
- No service discovery (Docker networks are good enough)
- No group video calls (WebRTC is strictly one-on-one for simplicity)
- **But it works, it's fast, and I can maintain it alone**

---

# 13. Simple Security Model

```mermaid
flowchart LR
    User["User User"] --> API[" API<br/>Check: Who are you?"]
    
    API --> Allowed["Allowed Allowed"]
    API --> Denied["Denied Denied"]
    
    Allowed --> Chat["Chat Can chat"]
    Allowed --> Video["Video Can watch"]
    Allowed --> WebRTC["WebRTC Can call one-on-one"]
    
    Denied --> Blocked["Blocked Go away"]
```

**The rule:** Nobody does anything important without checking with the API first. The API decides who gets to do what.

**Why this is enough:** All the chat servers and video servers do is pass data around. They don't make decisions. The API makes all the decisions. So even if a chat server gets hacked, it can't do much damage  -  it still has to ask the API for anything important.

**For one-on-one video:** The API creates the room and verifies both participants. The signaling server just helps them connect. Once connected, they talk directly  -  no way for a third person to join.

---

## Deployment and Operations

## Getting Started (Windows / Docker Desktop)

### Prerequisites

- Docker Desktop with WSL2 backend enabled (includes Docker Compose)
- Git
- Optional for local development outside containers: .NET SDK and Node.js

### 1. Clone the repository

Clone into `C:\CodingProject` as shown below:

```powershell
cd C:\CodingProject
git clone https://github.com/Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem.git
cd C:\CodingProject\Ahmedrix-Educational-Platfrom-Ecosystem
```

### 2. Configure environment variables

Create your local environment file from the template:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set required values before starting the stack. Do not commit real secrets.

| Variable | Required | Notes |
|---|---|---|
| `MSSQL_SA_PASSWORD` | Yes | SQL Server SA password. Must match the password in `ConnectionStrings__DefaultConnection`. |
| `InternalApi__ChatSyncKey` / `INTERNAL_CHAT_SYNC_KEY` | Yes | Internal chat sync key. Keep both values identical. |
| `BRIDGE_STREAM_SECRET` / `NMS_PUBLISH_SECRET` | Yes | Streaming/bridge auth secret. Keep both values identical. |
| `MediaServer__Password` | Yes | Media server password used by the .NET app. |
| `Database__ApplyMigrationsOnStartup` | Recommended on first deploy | Set to `true` to apply EF Core migrations automatically on app startup. |
| `Seed__AdminEmail` / `Seed__AdminPassword` | Optional | If set with `Database__ApplyMigrationsOnStartup=true`, the app seeds an initial admin user on startup. |
| `SmtpSettings__*` | Only if email is needed | SMTP server, port, sender, username, and password. |
| TURN/WebRTC secrets | As applicable | Configure TURN/WebRTC secrets for your deployment environment. |

Review other defaults in `.env.example` (connection strings, media server URLs/nodes, CORS origins) and adjust if your local setup differs.

### 3. Build and start the stack

From the repository root:

```powershell
docker compose up -d --build
```

The first build can take several minutes while images are built and dependencies are downloaded.

### 4. Verify deployment

Check service status:

```powershell
docker compose ps
```

Wait until services are running and health checks are healthy where applicable.

### 5. Access services

| Service | URL / Port | Notes |
|---|---|---|
| Main application | `http://localhost:5076` | ASP.NET Core web application |
| Chat load balancer | `ws://localhost:54321` | WebSocket chat endpoint |
| WebRTC | `http://localhost:8448` | WebRTC video platform |
| HLS | `http://localhost:8088` | HLS nginx endpoint |
| Video load balancer / NMS HTTP | `http://localhost:20000` | Video load balancer HTTP endpoint |
| RTMP ingest | `1936-1938` | NMS RTMP ingest ports |
| NMS APIs | `8001-8003` | NMS HTTP/API ports |
| Video bridge | `http://localhost:3001` | Bridge service port |

### 6. Stop the stack

Stop and remove containers:

```powershell
docker compose down
```

To also remove Docker-managed volumes (this deletes volume data):

```powershell
docker compose down -v
```

## Troubleshooting

- **SQL connection error after Docker Desktop restart (`Name or service not known` for `db`)**: run `.\scripts\dev-up.ps1`, or run the manual recovery:

  ```powershell
  docker compose up -d
  docker network connect --alias db ahmedrix-repo_chat_network sql_server_container
  docker compose up -d
  ```

- **Containers not healthy**: inspect status and logs.

  ```powershell
  docker compose ps
  docker compose logs --tail 100 <service-name>
  ```

- **Port conflicts**: ensure ports `5076`, `54321`, `8448`, `8088`, `20000`, `1936-1938`, `8001-8003`, `3001`, `3478`, and `1433` are available.
- **Configuration errors**: confirm `.env` exists in the repository root, required secrets are set, and paired values (`InternalApi__ChatSyncKey`/`INTERNAL_CHAT_SYNC_KEY`, `BRIDGE_STREAM_SECRET`/`NMS_PUBLISH_SECRET`) match.
- **First startup delay**: initial builds and SQL Server initialization can take several minutes.

# 16. Database Schema  -  ER Diagram & Architecture

## Overview

The database is the single source of truth for the entire Ahmedrix ecosystem. Only the .NET API writes to it. All other services (chat, video, WebRTC) read through the API or cache.

## Schema Diagram

```mermaid
erDiagram
    AspNetUsers ||--o{ UserCategories : has
    AspNetUsers ||--o{ Appointments : books
    AspNetUsers ||--o{ ChatMessages : sends
    
    Instructors ||--o{ Categories : creates
    Instructors ||--o{ LiveSessions : hosts
    Instructors ||--o{ Appointments : receives
    
    Categories ||--o{ CategoryItems : contains
    Categories ||--o{ UserCategories : enrolled_by
    Categories ||--o{ ChatMessages : belongs_to
    Categories ||--o{ LiveSessions : streams_in
    
    CategoryItems ||--o{ Contents : has
    CategoryItems ||--|| MediaTypes : uses
    
    AspNetUsers {
        string Id PK
        string UserName
        string Email
        string FirstName
        string LastName
        string Address1
        string Address2
        string PostCode
        bool EmailConfirmed
    }
    
    Instructors {
        int Id PK
        string Name
        string Email
        string Description
        string ProfileImagePath
    }
    
    Categories {
        int Id PK
        string Title
        string Description
        string ThumbnailImagePath
        int InstructorId FK
    }
    
    CategoryItems {
        int Id PK
        string Title
        string Description
        datetime DateTimeItemAdded
        int CategoryId FK
        int MediaTypeId FK
    }
    
    Contents {
        int Id PK
        string Title
        string HTMLContent
        string VideoLink
        int CategoryItemId FK
    }
    
    MediaTypes {
        int Id PK
        string Title
        string ImagePath
    }
    
    LiveSessions {
        int Id PK
        string Title
        string StreamKey
        datetime StartTime
        datetime EndTime
        bool IsActive
        bool IsDeleted
        int InstructorId FK
        int CategoryId FK
    }
    
    ChatMessages {
        int Id PK
        string Content
        datetime Timestamp
        string UserId FK
        int CategoryId FK
    }
    
    Appointments {
        int Id PK
        datetime AppointmentDate
        string Notes
        string RoomUrl
        string Status
        datetime CreatedAt
        string StudentId FK
        int InstructorId FK
    }
    
    UserCategories {
        int Id PK
        string UserId FK
        int CategoryId FK
    }
    
    AspNetRoles {
        string Id PK
        string Name
        string NormalizedName
    }
    
    AspNetUserRoles {
        string UserId FK
        string RoleId FK
    }
```

## Core Tables Explained

| Table | Purpose | Key Relationships |
|-------|---------|-------------------|
| **AspNetUsers** | User accounts (students) | Links to enrollments, messages, appointments |
| **Instructors** | Teacher profiles | Owns categories and live sessions |
| **Categories** | Courses/classes | Container for learning materials |
| **CategoryItems** | Modules within a course | Links to actual content |
| **Contents** | The actual lesson material | HTML, video links |
| **LiveSessions** | Active/recorded streams | Tracks stream keys and status |
| **ChatMessages** | Course chat history | Persisted from Redis |
| **Appointments** | One-on-one video sessions | Stores room URLs and status |
| **UserCategories** | Many-to-many: users enrolled in courses | Junction table |

## Key Design Decisions

**Single Source of Truth**
Only the .NET API writes to these tables. Chat servers, video servers, and WebRTC all sync through the API.

**Identity Integration**
AspNetUsers, AspNetRoles, AspNetUserRoles come from ASP.NET Core Identity  -  handles authentication out of the box.

**Soft Deletes**
LiveSessions uses `IsDeleted` flag instead of hard deletion. History is preserved.

**Audit Fields**
CreatedAt, StartTime, EndTime, Timestamp fields track when things happen.

**Room URLs**
Appointments stores WebRTC room URLs for one-on-one sessions  -  created by API, used by signaling server.

## Data Flow Through the System

```mermaid
flowchart LR
    subgraph Sources
        User["User Input"]
        Chat["Chat Messages"]
        Stream["Stream Metadata"]
    end
    
    subgraph API[" .NET API (Only Writer)"]
        Validate["Validation"]
        Save["Persistence"]
    end
    
    subgraph DB["DB SQL Server"]
        Users[(Users)]
        Courses[(Courses)]
        Messages[(Messages)]
        Sessions[(LiveSessions)]
    end
    
    subgraph Consumers
        ChatNodes["Chat Servers<br/>(Read via API)"]
        VideoNodes["Video Servers<br/>(Read via API)"]
        WebRTC["WebRTC Server<br/>(Read via API)"]
    end
    
    User --> API
    Chat --> API
    Stream --> API
    
    API --> Validate
    Validate --> Save
    Save --> DB
    
    DB -.-> ChatNodes
    DB -.-> VideoNodes
    DB -.-> WebRTC
```

## File Structure

The database files are mounted as volumes in Docker:

```
/database/
+-- aspnet-OnlineCoursesPlatform.mdf      # Primary data file (73 MB)
+-- aspnet-OnlineCoursesPlatform_log.ldf  # Transaction log (8 MB)
```

These files persist even when containers are destroyed  -  data survives restarts.

---

# 17. What I'd Tell Another Solo Developer

**If you're building something alone:**

1. **Make the core rock solid**  -  One API, one database. This is your source of truth. Don't let anything else touch it.

2. **Make the edge services disposable**  -  Chat servers, video servers  -  they can crash. Just restart them. No data lost.

3. **Use Redis to connect things**  -  It's simpler than building direct connections between services.

4. **Load balancers are your friend**  -  They prevent outages and make scaling easy.

5. **Document as you go**  -  This document is my memory. Six months from now, I'll thank myself.

6. **Accept trade-offs**  -  I don't have Kubernetes. I don't have service mesh. I don't have group video calls. But I have a system I can maintain alone, and it works.

---

# 18. Sample Images

<img width="1366" height="1404" alt="Screenshot 2026-02-15 at 01-27-34 My Learning Dashboard - Online Courses Platform" src="https://github.com/user-attachments/assets/df84ad4c-b78a-4e59-81be-349af7f08d6f" />

<img width="1363" height="881" alt="Screenshot 2026-02-15 at 01-28-40 Categories Management - Admin Dashboard" src="https://github.com/user-attachments/assets/b75d7389-bfa9-4dfa-9f4e-56b4a326507c" />

<img width="1351" height="1496" alt="Screenshot 2026-02-15 at 01-30-36 C# - Online Courses Platform" src="https://github.com/user-attachments/assets/9db342aa-e31d-497c-907f-afeb041e4882" />

<img width="892" height="509" alt="Screenshot 2026-02-15 at 01-29-42 - Online Courses Platform" src="https://github.com/user-attachments/assets/9662f05b-f93c-44fb-a9c3-2aeb5321718b" />

<img width="1350" height="648" alt="image" src="https://github.com/user-attachments/assets/7313132c-4566-401f-a283-f161b13ec3bc" />

<img width="1348" height="692" alt="image" src="https://github.com/user-attachments/assets/42e563aa-2e29-4730-8d32-d8f3f88fe3fe" />

<img width="1038" height="328" alt="image" src="https://github.com/user-attachments/assets/b9ef77df-5ff4-4919-b73e-fbd642c9151b" />

---

> **Note:** An AI Agent is currently under development and will be integrated into the ecosystem soon.

---

* -  Ahmed, Solo Architect & Developer*

## Repository

- GitHub: [Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem](https://github.com/Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem.git)
- Local clone path used in this guide: `C:\CodingProject\Ahmedrix-Educational-Platfrom-Ecosystem`

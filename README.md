# Ahmedrix Educational Platform Ecosystem

Ahmedrix Educational Platform Ecosystem is a multi-service educational platform that combines an ASP.NET Core web application with real-time chat, live streaming, HLS delivery, and one-to-one video communication. The repository is orchestrated with Docker Compose and includes SQL Server persistence, Redis-backed messaging, and HAProxy-based load balancing.

Repository: [Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem](https://github.com/Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem.git)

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

- **Backend**: ASP.NET Core 9, C#, MVC, ASP.NET Core Identity, MediatR
- **Data**: Microsoft SQL Server 2022, Entity Framework Core
- **Real-time messaging**: Node.js, Socket.IO/WebSocket, Redis
- **Streaming/media**: Node Media Server, FFmpeg, Nginx, HAProxy
- **Video calling**: Node.js, Express, Socket.IO, React/Vite client, Coturn
- **Infrastructure**: Docker, Docker Compose, PowerShell scripts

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
| `Seed__AdminEmail` / `Seed__AdminPassword` | Optional | If set with migrations on startup, the app seeds an initial admin user. |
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

## Repository

- GitHub: [Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem](https://github.com/Ahmed-yasser86/Ahmedrix-Educational-Platfrom-Ecosystem.git)
- Local clone path used in this guide: `C:\CodingProject\Ahmedrix-Educational-Platfrom-Ecosystem`

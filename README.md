# Ahmedrix Educational Ecosystem â€” Complete Technical Documentation


## âš ï¸ Before Running the Project

Before downloading or running the project, please review the **updated Deployment section** carefully.

It includes the correct setup steps and database attachment instructions.

Skipping these steps may lead to technical issues or runtime errors.

## âš™ï¸ Built From Scratch â€” No External Dependencies

This application was engineered entirely from the ground up.

Every core component â€” including architecture design, business logic, real-time communication, and infrastructure handling â€” was implemented manually as part of this project.

âŒ No third-party backend services  
âŒ No external APIs  
âŒ No plug-and-play platforms  

Everything you see here was designed and developed intentionally to demonstrate system understanding.

---

## ðŸ” Admin Demo Credentials

For testing the application, use the following admin account:

```text
Email: aminakazem91@gmail.com
Password: Password100!
```

> âš ï¸ This account is provided for demo purposes only. Do not use these credentials in any production environment.

---



## ðŸ“º Project Demo & Walkthrough

<div align="center">
  <h3>ðŸš€ Ahmedrix Educational Ecosystem - Demo Intro</h3>
  <a href="https://www.youtube.com/watch?v=B9bVgXK1Gqs">
    <img src="https://img.youtube.com/vi/B9bVgXK1Gqs/sddefault.jpg" alt="Ahmedrix Demo Intro" width="900" style="border-radius:10px; box-shadow: 0 4px 8px rgba(0,0,0,0.2);">
    <br>
    <br>
    <b>â–¶ï¸ Click to watch the introduction video of the project. Additional demo parts are available in other sections of the repository.</b>
  </a>
</div>


---



# 0. Executive Summary

The **Ahmedrix Educational Ecosystem** is a complete learning platform I built from scratch. It lets teachers stream live classes, chat with students, and host one-on-one video sessions â€” all while keeping data safe and handling thousands of users.

**What makes it special:** I'm the only developer. Every line of code, every container, and every architectural decision reflects a single vision â€” simplicity without sacrificing power.

The platform handles:
- **Real-time chat** with message history
- **Live video streaming** to thousands of students
- **One-on-one video calls** between teacher and student (private sessions)
- **User management** and course enrollment
- **All of it** running in containers I can restart with one command

---


# Document Control

| Version | Date | Author | Description |
|---------|------|--------|-------------|
| 1.0 | 2026 | Ahmed | Complete system documentation â€” built and maintained by one developer |

---

# Table of Contents

0. [Executive Summary](#0-executive-summary)
1. [Technical Stack](#1-technical-stack)
2. [Load Balancing & Traffic Orchestration](#2-load-balancing--traffic-orchestration)
3. [Project Structure](#3-project-structure)
5. [System at a Glance](#5-system-at-a-glance)
6. [Architecture Philosophy](#6-architecture-philosophy)
7. [How Everything Connects](#7-how-everything-connects)
8. [Core Modules](#8-core-modules)
9. [Request Flows](#9-request-flows)
10. [How Each Part Works Alone](#10-how-each-part-works-alone)
11. [What Each Component Does](#11-what-each-component-does)
12. [Why This Architecture Works for One Developer](#12-why-this-architecture-works-for-one-developer)
13. [Simple Security Model](#13-simple-security-model)
14. [Deployment](#14-deployment)
15. [Architectural Decisions](#15-architectural-decisions)
16. [Database Schema â€” ER Diagram & Architecture](#16-database-schema--er-diagram--architecture)
17. [What I'd Tell Another Solo Developer](#17-what-id-tell-another-solo-developer)
18. [Sample Images](#18-sample-images)

---

# 1. Technical Stack

The Ahmedrix Ecosystem is built using a modern, polyglot tech stack to ensure each component handles its specific responsibility with maximum efficiency.

| Component | Technology | Containers | Purpose |
|-----------|------------|------------|---------|
| Core Backend | ASP.NET Core 9 (C#) | 1 | Acting as the Central Data Authority â€” the only entity that touches the database |
| Database | Microsoft SQL Server | 1 | Primary persistent storage with EF Core as the ORM and automated schema setup |
| Messaging Hub | Redis, WebSockets (Alpine) | 1 | High-speed Pub/Sub messaging for real-time cross-node chat synchronization |
| Standalone Chat | JavaScript & WebSockets | 3 | Distributed nodes (Alpha, Beta, Gamma) designed for high-concurrency messaging |
| Media Servers | Node Media Server | 3 | Scalable cluster for RTMP/HLS ingestion and mass broadcasting to viewers |
| Video Bridge | Node.js | 1 | Managing internal signaling and media bridging between streaming services |
| Load Balancing | HAProxy | 2 | Traffic distribution and high availability (Active Health Checks) for chat and video |
| Real-Time Media | WebRTC API | 1 | Low-latency Peer-to-Peer one-on-one sessions between teacher and student |
| Infrastructure | Docker & Docker Compose | Total: 13 | Full-system containerization â€” one command to start the entire ecosystem |

---

# 2. Load Balancing & Traffic Orchestration

The system uses multiple Load Balancing layers to prevent bottlenecks and ensure 99.9% uptime. Each layer is designed for its specific job.

## 2.1 Chat Service Load Balancer

**Handles:** WebSocket connections for real-time messaging

```mermaid
flowchart LR
    Client["ðŸ‘¤ User"] --> LB["ðŸš¦ HAProxy Chat LB"]
    
    LB --> Node1["ðŸ’­ Chat Node Alpha"]
    LB --> Node2["ðŸ’­ Chat Node Beta"]
    LB --> Node3["ðŸ’­ Chat Node Gamma"]
    
    Node1 <--> Redis["ðŸ“¨ Redis Backplane"]
    Node2 <--> Redis
    Node3 <--> Redis
```

**How it works:**
- Client connects â†’ HAProxy assigns them to a specific chat node
- **Sticky Sessions (IP Hash)** ensure the client stays connected to the same node
- If the person they're messaging is on a different node, **Redis Backplane** routes the message across the cluster
- All messages are saved to the .NET API for persistence

**Why this matters:** Users stay connected to the same server, but Redis ensures everyone sees all messages anyway.

## 2.2 Video Streaming Load Balancer

**Handles:** RTMP ingest (teacher streaming) and playback (students watching)

```mermaid
flowchart TB
    Teacher["ðŸ‘¨â€ðŸ« Teacher"] --> VideoLB["ðŸš¦ HAProxy Video LB"]
    
    VideoLB --> NMS1["ðŸŽ¥ NMS Node 1"]
    VideoLB --> NMS2["ðŸŽ¥ NMS Node 2"]
    VideoLB --> NMS3["ðŸŽ¥ NMS Node 3"]
    
    NMS1 --> Students1["ðŸ‘¥ Students on Node 1"]
    NMS2 --> Students2["ðŸ‘¥ Students on Node 2"]
    NMS3 --> Students3["ðŸ‘¥ Students on Node 3"]
    
    Health["ðŸ’“ Health Checks<br/>Every 5 seconds"] -.-> NMS1
    Health -.-> NMS2
    Health -.-> NMS3
```

**How it works:**
- Teacher streams â†’ HAProxy sends them to the least busy NMS node
- Students connect â†’ HAProxy sends them to the node with lowest CPU/bandwidth usage
- **Active Health Checks** run every 5 seconds
- If a node fails â†’ Traffic reroutes to healthy nodes in milliseconds

**Why this matters:** Students always get the best available server. If a server dies, they barely notice the switch.

## 2.3 Load Balancer Summary

| Load Balancer | Type | Strategy | What It Handles |
|---------------|------|----------|-----------------|
| **Chat LB** | HAProxy | Sticky Sessions (IP Hash) | WebSocket connections, chat messages |
| **Video LB** | HAProxy | Least Connections | RTMP ingest |

**Why this matters for a solo developer:** Each load balancer is simple, focused, and does one job well. If something breaks, I know exactly which piece to look at. No magic, no mystery â€” just solid engineering I can maintain alone.

---

# 3. Project Structure

```text
Ahmedrix-Educational-Platform-Ecosystem/
â”‚
â”œâ”€â”€ ðŸŽ¯ Core Platform (ASP.NET Core 9 MVC)
â”‚   â”œâ”€â”€ Controllers/            â†’ REST API endpoints
â”‚   â”œâ”€â”€ Entities/               â†’ Domain models
â”‚   â”œâ”€â”€ Services/               â†’ Business logic layer
â”‚   â”œâ”€â”€ Areas/                  â†’ Different Areas within the app (admin, identity..etc)
â”‚   â””â”€â”€ Dockerfile              â†’ Core API container
â”‚
â”œâ”€â”€ ðŸ’¬ Chat Microservice (Node.js + Socket.io)
â”‚   â””â”€â”€ chat-service/
â”‚       â”œâ”€â”€ index.js            â†’ Main chat server
â”‚       â”œâ”€â”€ Client_Side.js      â†’ Client-side socket logic
â”‚       â”œâ”€â”€ database/           â†’ Message storage
â”‚       â”œâ”€â”€ haproxy-chat.cfg    â†’ Chat load balancer config
â”‚       â””â”€â”€ Dockerfile          â†’ Chat container
â”‚
â”œâ”€â”€ ðŸ“º Video Streaming Cluster (Node Media Server)
â”‚   â””â”€â”€ Vedio Streaming servers/
â”‚       â”œâ”€â”€ server1/            â†’ NMS instance 1
â”‚       â”œâ”€â”€ server2/            â†’ NMS instance 2
â”‚       â”œâ”€â”€ server3/            â†’ NMS instance 3
â”‚       â”œâ”€â”€ haproxy/            â†’ Video load balancer config
â”‚       â””â”€â”€ dashboard.html      â†’ Streaming dashboard
â”‚
â”œâ”€â”€ ðŸ“ž WebRTC Platform (One-to-One Video)
â”‚   â””â”€â”€ WebRTC Vedio Platfrom/
â”‚       â”œâ”€â”€ server.js           â†’ Signaling server
â”‚       â”œâ”€â”€ index.html          â†’ Client interface
â”‚       â”œâ”€â”€ js/                 â†’ Frontend logic
â”‚       â”œâ”€â”€ www/CSS/            â†’ Styling
â”‚       â””â”€â”€ Dockerfile          â†’ WebRTC container
â”‚
â””â”€â”€ ðŸ³ Infrastructure
    â”œâ”€â”€ .dockerignore           â†’ Docker exclusions
    â”œâ”€â”€ .gitignore           â†’ Git exclusions
    â”œâ”€â”€ docker-compose.yml  â†’ Full system orchestration
    â””â”€â”€ database/               â†’ SQL Server files (.mdf, .ldf)
   
```


# 5. System at a Glance

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚                    WHAT I BUILT                              â”‚
â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
â”‚                                                              â”‚
â”‚  ðŸŽ¯ One .NET API that controls everything                    â”‚
â”‚  ðŸ’¬ Three chat servers so messages never lag                 â”‚
â”‚  ðŸ“º Three video servers so thousands can watch               â”‚
â”‚  ðŸ¤ One signaling server for one-on-one video calls          â”‚
â”‚  ðŸ“¨ Redis to help chat servers talk to each other            â”‚
â”‚  ðŸš¦ Traffic cops (HAProxy) so no server gets too busy        â”‚
â”‚  ðŸ—„ï¸ SQL Server that only the API talks to                     â”‚
â”‚                                                              â”‚
â”‚  All running in Docker containers â€” start everything with:   â”‚
â”‚  > docker-compose up                                         â”‚
â”‚                                                              â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

---

# 6. Architecture Philosophy

**"Centralize control, distribute the work, keep it simple."**

| Principle | What It Means |
|-----------|---------------|
| **Single Source of Truth** | Only the .NET API writes to the database. Everyone else asks the API. |
| **Stateless Workers** | Chat and video servers can crash. Just restart them â€” no data lost. |
| **Horizontal Scaling** | More users? Add more chat servers. Add more video servers. Done. |
| **Infrastructure as Code** | Everything is in Docker. One file describes the whole system. |
| **Loose Coupling** | If chat breaks, video still works. If video breaks, chat still works. |

---

# 7. How Everything Connects

```mermaid
flowchart TB
    User["ðŸ‘¤ Student or Teacher"]
    
    subgraph Core["ðŸŽ¯ The Brain (.NET API)"]
        API[".NET API<br/>The Boss"]
        DB[("SQL Server<br/>The Memory")]
    end
    
    subgraph Chat["ðŸ’¬ Chat System"]
        ChatLB["ðŸš¦ Chat Traffic Cop"]
        Nodes["ðŸ’­ Chat Workers (3 servers)"]
        Redis["ðŸ“¨ Redis Messenger"]
    end
    
    subgraph Video["ðŸ“º Video System"]
        VideoLB["ðŸš¦ Video Traffic Cop"]
        Streamers["ðŸŽ¥ Video Workers (3 servers)"]
        Bridge["ðŸ”— Stream Manager"]
    end
    
    subgraph Interactive["ðŸ¤ One-on-One Video Calls"]
        WebRTC["ðŸ“ž Signaling Server<br/>Teacher-Student Only"]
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
- The **.NET API** is the boss â€” only it talks to the database
- **Chat workers** handle messages but ask the boss to save them
- **Video workers** stream to students but check with the boss who can watch
- **Redis** helps chat workers talk to each other
- **Traffic cops** make sure no worker gets overwhelmed
- **WebRTC server** helps set up one-on-one calls between teacher and student only

---

# 8. Core Modules

## 8.1 The .NET MVC â€” The Brain

This is the most important part. Everything goes through here.

```mermaid
flowchart TB
    subgraph Incoming["Who Talks to the API"]
        Users["ðŸ‘¤ Users logging in"]
        Chat["ðŸ’¬ Chat servers saving messages"]
        Video["ðŸ“º Video servers checking permissions"]
        WebRTC["ðŸ“ž Call server creating rooms"]
    end
    
    subgraph API["The API (.NET)"]
        Check["ðŸ” Check if allowed"]
        Logic["ðŸ§  Business logic"]
        Save["ðŸ’¾ Save to database"]
    end
    
    subgraph Outgoing["What the API Does"]
        Response["âœ… OK or âŒ Denied"]
        Events["ðŸ“§ Send emails<br/>ðŸ”” Send notifications"]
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
    User["ðŸ‘¤ User"] --> LB["ðŸš¦ Traffic Cop<br/>Picks least busy server"]
    
    LB --> Server1["ðŸ’­ Chat Server 1"]
    LB --> Server2["ðŸ’­ Chat Server 2"]
    LB --> Server3["ðŸ’­ Chat Server 3"]
    
    Server1 <--> Redis["ðŸ“¨ Redis<br/>Shares messages"]
    Server2 <--> Redis
    Server3 <--> Redis
    
    Server1 --> API["ðŸŽ¯ .NET API<br/>Saves messages forever"]
    Server2 --> API
    Server3 --> API
```

**Why three servers?** If one crashes, chat keeps working. If we get more users, I can add more servers.

**Why Redis?** So users on Server 1 can talk to users on Server 3. Redis shares messages between all servers instantly.


## ðŸ“º Project Demo & Walkthrough
<div align="center">
  <h3>ðŸš€ Real-Time Chat System â€” Technical Breakdown</h3>
  <a href="https://www.youtube.com/watch?v=I_NJTbcIkCE">
    <img src="https://img.youtube.com/vi/I_NJTbcIkCE/sddefault.jpg" alt="Real-Time Chat System Walkthrough" width="900" style="border-radius:10px; box-shadow: 0 4px 8px rgba(0,0,0,0.2);">
    <br>
    <br>
    <b>â–¶ï¸ Click to watch the technical architecture walkthrough and live chat demonstration.</b>
  </a>
</div>

## 8.3 The Video Streaming System

Three video servers so thousands of students can watch at once.

```mermaid
flowchart TB
    Teacher["ðŸ‘¨â€ðŸ« Teacher"] --> LB["ðŸš¦ Video Traffic Cop"]
    
    LB --> Worker1["ðŸŽ¥ Video Server 1"]
    LB --> Worker2["ðŸŽ¥ Video Server 2"]
    LB --> Worker3["ðŸŽ¥ Video Server 3"]
    
    Worker1 --> Students1["ðŸ‘¥ 300 Students"]
    Worker2 --> Students2["ðŸ‘¥ 300 Students"]
    Worker3 --> Students3["ðŸ‘¥ 300 Students"]
    
    Bridge["ðŸ”— Manager<br/>Watches everyone"] --- Worker1
    Bridge --- Worker2
    Bridge --- Worker3
```

**Why three servers?** Each server can handle about 300 students. Three servers = 900 students. Need more? Add more servers.

**What's the Bridge?** It watches all servers and helps balance the load. If one server gets too busy, the Bridge can send new streams to others.

## 8.4 The WebRTC System â€” One-on-One Video

For private one-on-one video calls between a teacher and a student. No groups, no extra participants â€” just teacher and student.

```mermaid
flowchart LR
    subgraph Clients
        Teacher["ðŸ‘¨â€ðŸ« Teacher"]
        Student["ðŸ‘©â€ðŸŽ“ Student"]
    end
    
    subgraph Signaling
        Signal["ðŸ“ž Signaling Server<br/>Only helps them connect"]
    end
    
    Teacher <--> Signal
    Student <--> Signal
    
    Teacher <-.-> Student
```

**How it works:**
1. Teacher requests a private session with a specific student
2. The signaling server helps them find each other
3. Once connected, video goes directly between them â€” no server needed
4. **No third person can join** â€” it's strictly one-on-one

**Why one-on-one only?** This is for private tutoring, office hours, and personal consultations. No group calls, no classrooms â€” just teacher and student.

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
    
    Note over Teacher,Student: Nobody else can join â€” it's private
```

---

# 10. How Each Part Works Alone

## 10.1 Chat System â€” Simple View

```
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚   ðŸš¦ TRAFFIC COP  â”‚
                    â”‚   (HAProxy)       â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜
              â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
              â–¼              â–¼              â–¼
        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
        â”‚ ðŸ’­ Server1â”‚  â”‚ ðŸ’­ Server2â”‚  â”‚ ðŸ’­ Server3â”‚
        â”‚ (Alpha)  â”‚  â”‚ (Beta)   â”‚  â”‚ (Gamma)  â”‚
        â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜
             â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                            â–¼
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚   ðŸ“¨ REDIS    â”‚
                    â”‚   (Messenger) â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

## 10.2 Video System â€” Simple View

```
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚   ðŸš¦ TRAFFIC COP  â”‚
                    â”‚   (HAProxy)       â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜
              â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
              â–¼              â–¼              â–¼
        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
        â”‚ ðŸ“º Server1â”‚  â”‚ ðŸ“º Server2â”‚  â”‚ ðŸ“º Server3â”‚
        â”‚          â”‚  â”‚          â”‚  â”‚          â”‚
        â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜
             â”‚             â”‚             â”‚
        â”Œâ”€â”€â”€â”€â–¼â”€â”€â”€â”€â”   â”Œâ”€â”€â”€â”€â–¼â”€â”€â”€â”€â”   â”Œâ”€â”€â”€â”€â–¼â”€â”€â”€â”€â”
        â”‚ 300     â”‚   â”‚ 300     â”‚   â”‚ 300     â”‚
        â”‚ Studentsâ”‚   â”‚ Studentsâ”‚   â”‚ Studentsâ”‚
        â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

## 10.3 The .NET API â€” The Boss

```
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚    WHO TALKS TO THE BOSS   â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                           â–¼           â–¼
              â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
              â”‚         THE BOSS              â”‚
              â”‚      (.NET API)               â”‚
              â”‚  "I decide who gets what"     â”‚
              â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                    â–¼           â–¼           â–¼
        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
        â”‚  âœ… ALLOW    â”‚  â”‚  âŒ DENY     â”‚  â”‚  ðŸ“§ SEND     â”‚
        â”‚  Access      â”‚  â”‚  Access      â”‚  â”‚  Email       â”‚
        â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                           â–¼
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚    ðŸ—„ï¸ DATABASE â”‚
                    â”‚  (SQL Server) â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

## 10.4 WebRTC System â€” One-on-One View

```
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚   THE BOSS (.NET) â”‚
                    â”‚  Creates rooms,  â”‚
                    â”‚  verifies users  â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                             â”‚
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚  SIGNALING SERVER â”‚
                    â”‚  Helps them find  â”‚
                    â”‚    each other     â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜
              â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
              â–¼                             â–¼
        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”                   â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
        â”‚ TEACHER  â”‚â—„â”€â”€â”€ Direct Video â”€â”€â–ºâ”‚ STUDENT  â”‚
        â”‚          â”‚       (P2P)        â”‚          â”‚
        â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜                   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
        
        âš ï¸ NO THIRD PERSON CAN JOIN âš ï¸
```

---

# 11. What Each Component Does

| Component | What It Does | Why I Built It This Way |
|-----------|--------------|------------------------|
| **.NET API** | The only thing that touches the database. Checks permissions, saves data, handles logic. | One source of truth = no data corruption. If I need to fix something, I know exactly where to look. |
| **SQL Server** | Stores everything â€” users, courses, messages, stream records | Reliable. I've used it before. It doesn't lose data. |
| **Chat Servers (x3)** | Handle live messaging. Three of them so they don't get overwhelmed. | If one crashes, chat still works. Students don't even notice. |
| **Redis** | Shares messages between chat servers | Without it, users on different servers couldn't chat with each other. |
| **Chat Load Balancer** | Decides which chat server handles each user | Prevents any single server from getting too busy and slowing down. |
| **Video Servers (x3)** | Receive streams from teachers, send to students | More servers = more students can watch at the same time. |
| **Video Load Balancer** | Sends students to the least busy video server | Smooth playback for everyone. No buffering because one server is overloaded. |
| **Video Bridge** | Watches all video servers, helps manage streams | Like a supervisor making sure no server is struggling. |
| **WebRTC Server** | Just helps teachers and students find each other for one-on-one video calls | Actual video goes directly between them â€” saves my server bandwidth. **Strictly one-on-one â€” no groups.** |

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
    User["ðŸ‘¤ User"] --> API["ðŸŽ¯ API<br/>Check: Who are you?"]
    
    API --> Allowed["âœ… Allowed"]
    API --> Denied["âŒ Denied"]
    
    Allowed --> Chat["ðŸ’¬ Can chat"]
    Allowed --> Video["ðŸ“º Can watch"]
    Allowed --> WebRTC["ðŸ“ž Can call one-on-one"]
    
    Denied --> Blocked["ðŸš« Go away"]
```

**The rule:** Nobody does anything important without checking with the API first. The API decides who gets to do what.

**Why this is enough:** All the chat servers and video servers do is pass data around. They don't make decisions. The API makes all the decisions. So even if a chat server gets hacked, it can't do much damage â€” it still has to ask the API for anything important.

**For one-on-one video:** The API creates the room and verifies both participants. The signaling server just helps them connect. Once connected, they talk directly â€” no way for a third person to join.

---

# 14. Deployment

```bash
# Start everything
docker-compose up --build


or
docker-compose up -d


# See what's happening
docker-compose logs -f


# Stop everything
docker-compose down


âš ï¸ Important: Database Attachment (First-Time Setup)

After starting the containers for the first time, you must manually execute the following command to attach the .mdf and .ldf files to the SQL Server instance:
Bash

docker exec -it sql_server_container /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P YourPass@8888 -C -i /var/opt/mssql/backup/setup.sql

Technical Notes:

    Credentials: This command uses the default system administrator (sa) password defined in the docker-compose.yml file (YourPass@8888 ).

    Timing: Run this command only after the SQL container status shows as Healthy (usually takes 30-60 seconds after the first boot).

    Persistence: You only need to run this once. The database will remain attached even if you stop and restart the containers.

    Configuration: If you modify the MSSQL_SA_PASSWORD in your environment variables, ensure you update it in this command as well.

```



Everything is in containers. If something breaks, I just restart that container. No reinstalling. No configuration drift. No "it works on my machine."

**The network:** All containers live in `chat_network` â€” a private Docker network. They can talk to each other, but nothing from outside can poke around unless I explicitly open a port.

---

# 15. Architectural Decisions

## Decision 1: One API to Rule Them All
**The problem:** I need multiple services but data must stay consistent.
**My solution:** Only the .NET API writes to the database.
**Why:** One source of truth eliminates data corruption.

## Decision 2: Multiple Chat Servers
**The problem:** One chat server can handle only so many connections.
**My solution:** Three chat servers with a load balancer.
**Why:** If one crashes, two still work. Redis keeps them in sync.

## Decision 3: Multiple Video Servers
**The problem:** Video streaming is CPU-heavy.
**My solution:** Three video servers with load balancing.
**Why:** Each server handles its share. 3 servers = 3x the viewers.

## Decision 4: Redis for Chat Sync
**The problem:** Users on different servers can't see each other's messages.
**My solution:** Redis Pub/Sub.
**Why:** Simple. Fast. Works.

## Decision 5: WebRTC for One-on-One Video Calls
**The problem:** Server-based video calling costs too much bandwidth.
**My solution:** WebRTC with strict one-on-one only.
**Why:** Direct peer-to-peer video. No server bandwidth used.

## Decision 6: Docker for Everything
**The problem:** Manual server setup is error-prone.
**My solution:** Everything in Docker.
**Why:** One command to start. Works the same everywhere.

---

# 16. Database Schema â€” ER Diagram & Architecture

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
AspNetUsers, AspNetRoles, AspNetUserRoles come from ASP.NET Core Identity â€” handles authentication out of the box.

**Soft Deletes**
LiveSessions uses `IsDeleted` flag instead of hard deletion. History is preserved.

**Audit Fields**
CreatedAt, StartTime, EndTime, Timestamp fields track when things happen.

**Room URLs**
Appointments stores WebRTC room URLs for one-on-one sessions â€” created by API, used by signaling server.

## Data Flow Through the System

```mermaid
flowchart LR
    subgraph Sources
        User["User Input"]
        Chat["Chat Messages"]
        Stream["Stream Metadata"]
    end
    
    subgraph API["ðŸŽ¯ .NET API (Only Writer)"]
        Validate["Validation"]
        Save["Persistence"]
    end
    
    subgraph DB["ðŸ—„ï¸ SQL Server"]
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
â”œâ”€â”€ aspnet-OnlineCoursesPlatform.mdf      # Primary data file (73 MB)
â””â”€â”€ aspnet-OnlineCoursesPlatform_log.ldf  # Transaction log (8 MB)
```

These files persist even when containers are destroyed â€” data survives restarts.

---

# 17. What I'd Tell Another Solo Developer

**If you're building something alone:**

1. **Make the core rock solid** â€” One API, one database. This is your source of truth. Don't let anything else touch it.

2. **Make the edge services disposable** â€” Chat servers, video servers â€” they can crash. Just restart them. No data lost.

3. **Use Redis to connect things** â€” It's simpler than building direct connections between services.

4. **Load balancers are your friend** â€” They prevent outages and make scaling easy.

5. **Document as you go** â€” This document is my memory. Six months from now, I'll thank myself.

6. **Accept trade-offs** â€” I don't have Kubernetes. I don't have service mesh. I don't have group video calls. But I have a system I can maintain alone, and it works.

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

*â€” Ahmed, Solo Architect & Developer*

*Built from scratch. Maintained by one person. Ready for thousands.*


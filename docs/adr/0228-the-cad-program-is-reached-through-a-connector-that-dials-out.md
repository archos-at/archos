---
status: accepted
date: 2026-12-22
decision-makers: Matthias Bigl
consulted:
informed: everyone who ships to this repo
---

# The CAD program is reached through a connector that dials out, and the database is the queue between them

## Context and Problem Statement

An office draws in its CAD program. Until now the workspace knew a building only
once somebody had exported it as IFC and filed it, so the agent answered about
last week's model, and whatever it found had to be carried back by hand.

The agent runs in the cloud and the model is open on a person's machine, behind
an office firewall. Archicad can be driven from outside through the open source
Tapir add-on, and the project behind it publishes an MCP server
(`tapir-archicad-mcp`) that runs beside Archicad. How does the agent reach the
model a person has open, read it, and change it, without the office opening
anything to the internet and without the person installing several things?

## Decision Drivers

* The person installs one thing, and works with the workspace inside Archicad.
* Nothing listens for the internet on the person's machine.
* A change to somebody's model is never made twice and never made unseen.
* It works for Archicad 25 to 30, the versions Tapir 3 ships for.
* Our own code in Archicad stays small: every Archicad version needs its own
  build of it.
* No new server to run.

## Considered Options

* **A. Fork Tapir**, or write our own add-on commands and MCP server.
* **B. The official Tapir add-on and MCP server, unmodified**, started by a
  connector of ours, beside a small add-on that shows the workspace.
* **C. The person's own agent on the desktop** with the Tapir MCP server and our
  door side by side.
* **D. IFC round trips**: watch a folder, file each export, send changes back as BCF.

For the way between the cloud and the machine:

* **1. The connector asks over HTTPS and the request waits** (long polling),
  with the calls as rows in Postgres.
* **2. A WebSocket gateway** as a service of its own, holding every machine's
  connection.
* **3. The browser in the palette relays** between the two.

## Decision Outcome

Chosen: **B with 1.**

One installer brings four parts: the Tapir add-on as released, our add-on with
the palette, our connector, and the Tapir MCP server as the connector's child.
The palette shows the workspace itself, the same application as in the browser.
There is no second, smaller interface to build and keep.

The connector makes outbound HTTPS requests only. It asks for work, waits up to
25 seconds, runs one call at a time and posts the answer. A call is a row in
`cad_calls`; a message over the live bus only shortens the wait. No replica
holds a machine's connection, so a deploy interrupts nobody, and there is no new
service.

The rules that hold on this path:

1. **A machine belongs to one person in one office.** It carries a credential of
   its own, exchanged for a code that is used once within ten minutes, stored as
   a hash, and gone when the person disconnects it. Every table is readable by
   that person alone, by row level security.
2. **The agent previews, the person decides.** A preview runs in Archicad and is
   rolled back, and shows each value before and after. Applying is an operation
   the person decides (`personDecides`), and it writes exactly what was previewed.
3. **An apply runs at most once.** It is refused when the model moved on since the
   preview. If the connection breaks while it writes, the change is `unknown` and
   nobody sends it again.
4. **Commands are classified, not trusted.** The connector lets a command through as
   a read or as a change, by a list it carries; an unknown one is refused.
5. **What is read from a model is not kept.** Whoever takes an answer deletes it. A
   preview, its outcome and the last check stay, for that person alone.

The agent reaches this through the door like everything else (ADR-0122):
`cad-read` reads, `cad-change` does the rest by `act`.

### Consequences

* Good, because the agent works on the model as it is now, unfiled work included,
  and shows what it means in the person's own Archicad.
* Good, because Tapir's fixes and new commands arrive by moving a pinned version.
* Good, because another CAD program needs a connector that speaks the same
  contract; the tables, the operations and the palette stay.
* Bad, because a call costs a round trip through Postgres and the office's
  internet connection on top of what Archicad needs.
* Bad, because every connected machine keeps one request open. The rate limit
  and the number of replicas have to be sized for that.
* Bad, because Tapir listens on a local port without a password, as it does
  wherever it is installed: another program on the same machine can use it.
* Bad, because the first Windows release needs a developer id from Graphisoft and
  a certificate to sign with, both of which only the owner can obtain.

### Confirmation

`bff/cad/cad.integration.spec.ts` runs rules 1 and 3 against a real Postgres as the
restricted role. `contracts/cad-connector.json` holds an example of every message;
the workspace's and the connector's suites both read it. The connector's suite runs
the real Tapir MCP server against a simulated Archicad 25 and 30.

## Pros and Cons of the Options

### A. Fork Tapir, or write our own

* Good, because we would decide which commands exist and could close the local port.
* Bad, because we would maintain an Archicad API surface for six versions to get
  what the open project already ships.

### C. The person's own desktop agent

* Good, because it works today without us.
* Bad, because the office's knowledge, rights and record stay outside: nobody but
  that person knows what was changed, and there is no preview.

### D. IFC round trips

* Good, because nothing new runs on the machine.
* Bad, because the agent keeps answering about a file, never the open model.

### 2. A WebSocket gateway

* Good, because a call arrives some milliseconds sooner.
* Bad, because it is one more service to run, and each deploy cuts every connection.

### 3. The palette relays

* Good, because it needs no credential for the machine.
* Bad, because closing the palette would end the work, and a web page would be
  allowed to drive a local program.

## More Information

[How it is built](../architecture/cad-connection.md). Until this record, the design
assumed a read-only pilot; the owner decided on 2026-12-21 to build writes from the start.

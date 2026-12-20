# Feature: Networking & security tools

All logic in `packages/core-nettools` (pure TS, platform-agnostic), UI in `apps/web/src/features/tools`. Client-side except "My IP & headers".

## Tools
| Tool | Behaviour |
|---|---|
| **IPv4 subnet calculator** | Input `a.b.c.d/nn` or address + mask (dotted or prefix). Output: network, broadcast, first/last host, host count (`/31` = 2 point-to-point, `/32` = 1), wildcard mask, mask in dotted/binary, class & type (private RFC 1918, loopback, link-local, CGNAT 100.64/10, multicast, documentation). Binary view highlighting network/host bits |
| **VLSM planner (IPv4)** | Input base network + list of `{name, hostsNeeded}`; allocate largest-first, aligned; output table (name, needed, allocated size, network/prefix, range, broadcast, waste); error when it doesn't fit |
| **IPv6 calculator** | Input `addr/prefix` (any compressed form); output full and compressed (RFC 5952) forms, network prefix, first/last address, number of /64 subnets, type (global unicast, ULA fc00::/7, link-local fe80::/10, multicast, loopback, documentation 2001:db8::/32). `bigint` arithmetic |
| **DNS lookup** | Name + record type (A, AAAA, CNAME, MX, TXT, NS, SOA, CAA, PTR (auto-reverse for IPs), SRV); queries Cloudflare DoH JSON from the browser, fallback Google; shows status (NOERROR/NXDOMAIN…), answers with TTL, AD (DNSSEC) flag; compare-both-resolvers toggle |
| **My IP & request headers** | `GET /api/tools/whoami` (authenticated): client IP as seen by the server (from trusted proxy), IP version, request headers sorted by name, minus credentials and proxy headers (list in SECURITY.md §2 I4) |
| **Encoders** | Base64 (standard + URL-safe), hex, URL encode/decode, UTF-8 aware; live two-way conversion |
| **Hashes** | SHA-1, SHA-256, SHA-384, SHA-512 via WebCrypto `crypto.subtle.digest` for text or file (hex + base64). MD5 not offered (not in WebCrypto; obsolete) |
| **Ports & protocols cheat sheet** | Static searchable table (port, protocol TCP/UDP, service, note) for ~60 common ports + OSI/TCP-IP layer reference; data in `core-nettools/consts` |

## Rules
- Invalid input → inline validation message (localised), never throws to UI.
- Calculations deterministic and pure; UI state in URL params (shareable/bookmarkable).
- CSP `connect-src` includes the two DoH hosts only.

## Assumptions
- IPv4 input: the address and the mask are separated by `/` or whitespace; the mask is a prefix length (`0`–`32`, optional leading `/` in a separate mask field) or a dotted mask with contiguous one bits. Leading zeros are rejected in octets and prefixes (`010.0.0.1`, `/08`), because some parsers read them as octal. Surrounding whitespace of the whole input is ignored.
- /31 and /32 have no broadcast address (shown as none); /31 has 2 usable hosts (RFC 3021), /32 has 1.
- Besides the listed ranges, the IPv4 type also names `thisNetwork` (0.0.0.0/8), `broadcast` (255.255.255.255) and `reserved` (240.0.0.0/4); anything else is `public`. Type and class describe the entered address, not the network.
- IPv4 calculator page: the URL param is `subnet` and holds the text as typed, also while it is invalid. The number of all addresses in the subnet is shown next to the number of hosts. Messages appear while typing, without waiting for the field to lose focus.
- VLSM: the smallest block is /30 (the textbook rule: needed hosts + network + broadcast address); /31 and /32 are never assigned, even for 1 or 2 hosts. Host bits set in the base network are ignored (`192.168.1.77/24` plans `192.168.1.0/24`). Needed hosts is a whole number of at least 1. Waste is the number of usable addresses left over (a /25 for 100 hosts wastes 26). Rows come out largest first; equal requirements keep the order they were entered in.
- VLSM page: the URL params are `base` and, for each row, one `name` and one `hosts` param, all as typed; when the counts of `name` and `hosts` differ, the rows are ignored. A row with both fields empty takes no part in the plan; a row with a name but no valid number of hosts is an error, and a row without a name is called "Network 2" after its position. Only the first row with an invalid number is marked. There is always at least one row, so the only one cannot be removed. The range column shows the usable hosts, the size column all addresses of the subnet.
- IPv6 input: the address and the prefix length (`0`–`128`, no leading zeros) are separated by `/` or whitespace. Any RFC 4291 text form is accepted, including a dotted-quad tail (`::ffff:192.0.2.1`); zone ids (`%eth0`) and brackets are rejected. `::` must stand for at least one group.
- IPv6 compressed form: IPv4-mapped addresses (`::ffff:0:0/96`) keep the dotted quad (RFC 5952 §5), all others are plain hex. The reverse (PTR) name has no trailing dot.
- IPv6 first/last address is the whole range of the subnet. A prefix longer than /64 has 0 subnets of size /64.
- IPv6 calculator page: the URL param is `subnet` (as on the IPv4 page) and holds the text as typed. The entered address is shown compressed and in full, each with its prefix; the /64 count is shown with every digit (2^64 for /0), not rounded.
- Besides the listed ranges, the IPv6 type also names `unspecified` (`::`), `ipv4Mapped` (`::ffff:0:0/96`) and the second documentation range 3fff::/20 (RFC 9637). Global unicast is 2000::/3, the space IANA allocates from; anything else is `reserved`. The type describes the entered address, not the network.
- DNS names: letters, digits, `-`, `_` and dots; surrounding whitespace and a trailing dot are ignored, `.` is the root zone. Non-ASCII (IDN) names are rejected with their own error code: the user enters the punycode form (`xn--…`).
- DNS fallback: Google is asked only when Cloudflare is unreachable or answers with a 5xx; a 4xx (incl. 429), an unexpected body and DNS failures such as NXDOMAIN or SERVFAIL are shown as they are. When both resolvers fail, the error shown is Google's.
- DNS lookup page: a query runs only when the form is sent, not while typing and not when the page opens; the URL params `name`, `type` and `compare=1` hold the last query sent, so a bookmark fills the form but asks nothing until it is sent (no request to a third party just from opening a link). Each resolver gets 5 seconds before it counts as unreachable. Compare mode asks both resolvers once each, without fallback, and shows each answer or error as it is. A PTR lookup of an IPv6 address asks for its `ip6.arpa` name; any other name is looked up as typed. Answer data is shown as the resolver wrote it (trailing dots, TXT quotes).
- Base64 and hex decoding ignore whitespace, so wrapped text can be pasted. Base64 padding may be left out, but padding that is there has to be complete; unused bits of the last character are ignored (like the browser's `atob`). The standard and the URL-safe alphabet are not mixed: `-` and `_` are invalid in standard Base64, `+` and `/` in the URL-safe one.
- Base64 URL-safe output has no padding (as in JWT); hex output is lower case without separators, and a `0x` prefix or `:` separators are rejected on input.
- URL encoding works on a URL component like `encodeURIComponent` (everything except letters, digits and `-_.~!*'()` is escaped). When decoding, `+` stays a plus sign and characters that are not escaped are kept.
- Decoded bytes that are not valid UTF-8 are an error, never replaced by `U+FFFD`.
- Encoders page: the URL param `encoding` keeps only the chosen encoding (`base64` when missing or unknown), never the entered text, which may be a token or a password. A message belongs to the field being edited; the other field keeps its last value. Switching the encoding encodes the text field again, so the text is what survives a switch.
- Hashes page: the URL param `source` (`text` when missing or unknown, or `file`) keeps only what is hashed, never the entered text. The text is hashed while typing and exactly as entered; an empty field shows the hashes of the empty input. A text with a lone surrogate is an error, as in the encoders. A file is read into memory as a whole (WebCrypto cannot hash in parts), so there is no fixed size limit: a file the browser cannot read or hold shows a message. Switching the source or opening the file picker drops the chosen file.
- My IP: an IPv4-mapped IPv6 client (`::ffff:a.b.c.d`) is shown as IPv4; the interface suffix of a link-local address (`%eth0`) is dropped. Header names are shown in lower case, as the server receives them.
- Ports: the protocols are those the service really uses (SSH is TCP only, although IANA registers UDP too). Entries whose common use differs from the IANA registry are marked: the port is registered for another service (1521, 6443, 8443) or not assigned (51820). The search matches a whole port number (`80` does not find 8080) or a part of the service name.
- Layers: the TCP/IP model has the four layers of RFC 1122; OSI layers 5–7 map to application, 1–2 to link. TLS is listed under the presentation layer and ARP under the data link layer, as most textbooks do.
- Ports page: the URL param is `search` and holds the text as typed. A search that matches nothing shows a message in place of the table; the layer reference stays visible. Protocols are shown as `TCP, UDP`; an entry marked against the IANA registry says so under its note.

## Acceptance criteria
- [x] Property/table tests for IPv4: `/0`, `/8`, `/24`, `/30`, `/31`, `/32`, invalid octets, leading zeros policy (reject).
- [x] VLSM tests with known textbook examples (incl. exact-fit and overflow).
- [x] IPv6 tests: compression rules (longest zero run, lower-case, no single-group `::`), `::`, `::1`, IPv4-mapped.
- [x] DoH response zod schema tested against recorded responses; fallback on simulated failure.

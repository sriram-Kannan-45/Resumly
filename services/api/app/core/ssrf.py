from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse


def is_private_or_reserved_ip(raw_ip: str) -> bool:
    try:
        ip = ipaddress.ip_address(raw_ip.strip("[]").split("%")[0])
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_outbound_url(raw_url: str, *, allow_private: bool = False) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.username or parsed.password:
        raise ValueError("URL credentials are not permitted.")
    if parsed.scheme != "https" and not (allow_private and parsed.scheme == "http"):
        raise ValueError("Only HTTPS URLs are permitted.")
    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        raise ValueError("Hostname is missing.")

    if not allow_private:
        if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
            raise ValueError("Internal hostnames are blocked by SSRF policy.")
        try:
            ip = ipaddress.ip_address(host)
            if is_private_or_reserved_ip(str(ip)):
                raise ValueError("Private or reserved IPs are blocked by SSRF policy.")
        except ValueError as exc:
            if "blocked" in str(exc):
                raise
            # Hostname -> resolve DNS to block rebinding to internal IPs
            try:
                infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
            except OSError as dns_exc:
                raise ValueError("Unable to resolve hostname.") from dns_exc
            if not infos:
                raise ValueError("Hostname did not resolve.")
            for info in infos:
                addr = info[4][0]
                if is_private_or_reserved_ip(addr):
                    raise ValueError("Hostname resolves to a blocked private/reserved IP.")

    return raw_url.strip()

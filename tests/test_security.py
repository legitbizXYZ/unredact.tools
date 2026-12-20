"""Security regression tests for XML/zip hardening, web headers, and media timeouts."""
from __future__ import annotations

import io
import subprocess
import zipfile

import pytest
from fastapi.testclient import TestClient

from unredact_tools import media, office, xmp
from unredact_tools.model import Report
from unredact_tools.web import app as web_app


def _make_docx(core_xml: bytes) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
                   b'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr("word/document.xml",
                   b'<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>')
        z.writestr("docProps/core.xml", core_xml)
    return buf.getvalue()


def test_office_xxe_blocked(tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("TOP_SECRET_XXE_MARKER_12345")
    xxe_core = (
        f'<?xml version="1.0"?>'
        f'<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file://{secret}">]>'
        f'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        f' xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:creator>&xxe;</dc:creator></cp:coreProperties>'
    ).encode()
    rep = office.scan_office(_make_docx(xxe_core), visual=False)
    rendered = " ".join(f.detail for f in rep.findings)
    assert "TOP_SECRET_XXE_MARKER_12345" not in rendered


def test_xmp_xxe_blocked(tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("TOP_SECRET_XMP_MARKER_67890")
    pkt = (
        f'<?xml version="1.0"?>'
        f'<!DOCTYPE x [<!ENTITY xxe SYSTEM "file://{secret}">]>'
        f'<x:xmpmeta xmlns:x="adobe:ns:meta/">'
        f'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"'
        f' xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<rdf:Description><dc:creator>&xxe;</dc:creator></rdf:Description>'
        f'</rdf:RDF></x:xmpmeta>'
    ).encode()
    rep = Report("test.jpg", "image/jpeg")
    xmp.scan_xmp(rep, pkt)
    rendered = " ".join(f.detail for f in rep.findings)
    assert "TOP_SECRET_XMP_MARKER_67890" not in rendered


def test_office_zip_bomb_bounded(monkeypatch):
    monkeypatch.setattr(office, "MAX_PART_BYTES", 1024)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b"A" * 4096)
    raw = buf.getvalue()

    rep = office.scan_office(raw, visual=False)
    assert any("decompressed size limit" in e for e in rep.errors)

    with pytest.raises(ValueError, match="decompressed size limit"):
        office.Package(raw)


def test_web_host_redirect_no_open_redirect():
    client = TestClient(web_app.app, follow_redirects=False)
    r_evil = client.get("/privacy", headers={"host": "www.evil.com"})
    assert r_evil.status_code == 200
    assert "evil.com" not in r_evil.headers.get("location", "")

    r_www = client.get("/privacy", headers={"host": "www.unredact.tools"})
    assert r_www.status_code == 301
    assert r_www.headers["location"] == "https://unredact.tools/privacy"


def test_web_csp_includes_form_action():
    client = TestClient(web_app.app)
    r = client.get("/")
    assert r.status_code == 200
    assert "form-action 'self'" in r.headers["content-security-policy"]


def test_contact_rejects_comma_in_email_and_uses_canonical_host(monkeypatch):
    sent = []
    monkeypatch.setattr(web_app, "CONTACT_TO", "ops@example.test")
    monkeypatch.setattr(web_app, "_send", lambda msg: sent.append(msg))
    web_app._recent.clear()
    client = TestClient(web_app.app, follow_redirects=False)

    bad = client.post("/api/contact", data={"email": "a@b.com,c@d.com", "message": "hi"})
    assert bad.status_code == 303
    assert "error=invalid" in bad.headers["location"]
    assert not sent

    ok = client.post(
        "/api/contact",
        headers={"host": "spoofed.evil.test"},
        data={"email": "user@example.com", "message": "hello there"},
    )
    assert ok.status_code == 303
    assert "?sent" in ok.headers["location"]
    assert len(sent) == 1
    assert "spoofed.evil.test" not in sent[0]["From"]
    assert "spoofed.evil.test" not in sent[0]["Subject"]


def test_media_timeout_handled(monkeypatch, tmp_path):
    dummy = tmp_path / "clip.mp4"
    dummy.write_bytes(b"\x00" * 16)
    monkeypatch.setattr(media, "have_ffmpeg", lambda: True)

    def _boom(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=args[0], timeout=kwargs.get("timeout", 1))

    monkeypatch.setattr(media.subprocess, "run", _boom)

    rep = media.scan_media(str(dummy))
    assert any("timed out" in e for e in rep.errors)

    with pytest.raises(RuntimeError, match="timed out"):
        media.sanitize_media(str(dummy), str(tmp_path / "out.mp4"))

"""Turn what CDA and RDA publish into one of a few plain verdicts. The authority's own words always travel with it.

  noc      the plan is approved and the NOC / final sanction is issued
  plan     the layout plan is approved, but no NOC or final sanction is shown
  revoked  an approval was cancelled or withdrawn, or the authority disputes it
  illegal  the name is on the authority's illegal list
  gov      PHATA names it among its schemes; its page gives no status
"""
import re

ORDER = ["gov", "noc", "plan", "revoked", "illegal"]


def cda_verdict(lop, noc):
    lop, noc = (lop or "").lower(), (noc or "").lower()
    if "cancel" in lop or "cancel" in noc:
        return "revoked"
    if noc.startswith(("issued", "approved")) and "approved" in lop:
        return "noc"
    if "approv" in lop:
        return "plan"
    return "revoked" if lop else None


def cda_words(s):
    return f"Layout plan: {s['lop'] or 'not shown'}. NOC: {s['noc'] or 'not shown'}."


def rda_verdict(note):
    n = (note or "").lower()
    if re.search(r"withdrawn|cancel", n):
        return "revoked"
    # "extension is illegal" is a warning about one part; any other "illegal" is about the scheme itself
    rest = re.sub(r"\b(?:extension(?:\s*&\s*sector\s*\d+)?|sector\s*\d+)\s+is\s+illegal", "", n)
    if "illegal" in rest:
        return "revoked"
    if re.search(r"final noc issued|final sanction issued|completion certificate is issued", n):
        return "noc"
    return "plan"


def rda_words(note):
    n = " ".join((note or "").split())
    if not n:
        return "Listed as approved, with no further detail."
    n = re.sub(r"\b(lop|noc|rda|dha|tma|phata|ict|ghq)\b", lambda m: m.group(1).upper(), n, flags=re.I)
    n = re.sub(r"\s+([,.)])", r"\1", n).replace("( ", "(")
    return n[0].upper() + n[1:] + ("" if n.endswith(".") else ".")


def partial_warning(note):
    return bool(re.search(r"extension(?:\s*&\s*sector\s*\d+)?\s+is\s+illegal", note or "", re.I))

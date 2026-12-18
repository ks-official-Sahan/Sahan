// RFC 9116 section 3: scanners that do not look under /.well-known fall back to
// the top-level path. Same file; its Canonical field names the well-known one.
export { GET } from "../.well-known/security.txt/route";

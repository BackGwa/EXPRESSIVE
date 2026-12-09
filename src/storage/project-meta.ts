import { project } from "../ae/host";
import { randomId } from "../util/id";

const NAMESPACE = "https://backgwa.dev/ns/expressive/1.0/";
const DESCRIPTION = new RegExp(`<rdf:Description[^>]*xmlns:expressive="${NAMESPACE.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"[^>]*>[\\s\\S]*?</rdf:Description>`);
const EMPTY_PACKET = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"></rdf:RDF></x:xmpmeta>`;

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function unescapeXml(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export function readProjectId(): string | null {
  const block = project().xmpPacket.match(DESCRIPTION)?.[0] ?? "";
  const match = block.match(/<expressive:projectId>([\s\S]*?)<\/expressive:projectId>/);
  return match && match[1] ? unescapeXml(match[1]) : null;
}

function writeProjectId(projectId: string): void {
  const description = `<rdf:Description rdf:about="" xmlns:expressive="${NAMESPACE}"><expressive:projectId>${escapeXml(projectId)}</expressive:projectId></rdf:Description>`;
  const current = project();
  const packet = current.xmpPacket.includes("</rdf:RDF>") ? current.xmpPacket : EMPTY_PACKET;
  current.xmpPacket = DESCRIPTION.test(packet) ? packet.replace(DESCRIPTION, description) : packet.replace("</rdf:RDF>", `${description}</rdf:RDF>`);
}

export function ensureProjectId(): string {
  const existing = readProjectId();
  if (existing) return existing;
  const projectId = randomId();
  writeProjectId(projectId);
  return projectId;
}

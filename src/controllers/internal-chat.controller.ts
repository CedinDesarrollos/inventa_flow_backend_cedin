import type { Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import type { AuthRequest } from '../middleware/auth.middleware';
import { fileFilter } from './upload.controller';

// Chat interno entre usuarios (1 a 1) y comunicados. Nadie, ni ADMIN, lee conversaciones ajenas:
// toda consulta filtra por el usuario autenticado como emisor o receptor.

export const VISIBLE_DAYS = 30;
const OLDER_PAGE = 50;
export const ANNOUNCEMENT_ROLES = ['SECRETARY', 'ADMIN'];

const cutoff = () => new Date(Date.now() - VISIBLE_DAYS * 24 * 60 * 60 * 1000);
const userBrief = { select: { id: true, fullName: true, role: true } };
const patientBrief = { select: { id: true, firstName: true, lastName: true } };
const content = z.string().trim().min(1, 'El mensaje está vacío').max(4000, 'El mensaje es demasiado largo');
const before = z.string().datetime().transform(d => new Date(d)).optional();
const beforeId = z.string().min(1).optional();
const newestFirst = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/** Cursor estable (fecha + id): no salta filas con la misma fecha al paginar. */
const olderThanCursor = (createdAt: Date, id?: string) =>
    id ? { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] } : { createdAt: { lt: createdAt } };

// Fuera del alcance de express.static: app.ts bloquea /uploads/internal-chat.
// Carpeta con punto: express.static ignora dotfiles aun con la URL codificada (%2e, %69...), así no hay acceso público.
export const ATTACHMENT_DIR = path.join(process.env.UPLOAD_DIR || path.join(__dirname, '../../public/uploads'), '.internal-chat');
fs.mkdirSync(ATTACHMENT_DIR, { recursive: true });
export const chatUpload = multer({
    storage: multer.diskStorage({
        destination: ATTACHMENT_DIR,
        filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
    }),
    fileFilter,
    limits: { fileSize: 20 * 1024 * 1024, files: 1 }
});
const optionalId = z.preprocess(v => (v === '' ? undefined : v), z.string().min(1).nullish());

const fail = (res: Response, error: unknown, message: string) => {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0]?.message ?? 'Datos inválidos' });
    console.error(message, error);
    return res.status(500).json({ error: message });
};

/** Usuarios activos a quienes se puede escribir. */
export const listChatUsers = async (req: AuthRequest, res: Response) => {
    try {
        const users = await prisma.user.findMany({
            where: { isActive: true, id: { not: req.user!.userId } },
            select: { id: true, fullName: true, role: true },
            orderBy: { fullName: 'asc' }
        });
        res.json(users);
    } catch (error) {
        fail(res, error, 'Error al obtener usuarios');
    }
};

/** Una fila por persona con la que hay mensajes: último mensaje y no leídos. */
export const listConversations = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        // Último mensaje con cada persona, sin límite de volumen.
        const recent = await prisma.$queryRaw<{ other: string; senderId: string; content: string; createdAt: Date; patientId: string | null; attachmentName: string | null }[]>`
            SELECT DISTINCT ON (other) other, sender_id AS "senderId", content, created_at AS "createdAt", patient_id AS "patientId", attachment_name AS "attachmentName"
            FROM (
                SELECT CASE WHEN sender_id = ${me} THEN recipient_id ELSE sender_id END AS other, id, sender_id, content, created_at, patient_id, attachment_name
                FROM "inventa_clinical_app"."internal_messages"
                WHERE sender_id = ${me} OR recipient_id = ${me}
            ) t
            ORDER BY other, created_at DESC, id DESC`;
        const unread = await prisma.internalMessage.groupBy({
            by: ['senderId'],
            where: { recipientId: me, readAt: null },
            _count: { _all: true }
        });
        const unreadBy = new Map(unread.map(u => [u.senderId, u._count._all]));
        const last = new Map(recent.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(m => [m.other, m]));
        const users = await prisma.user.findMany({ where: { id: { in: [...last.keys()] } }, select: { id: true, fullName: true, role: true, isActive: true } });
        const byId = new Map(users.map(u => [u.id, u]));
        res.json([...last.entries()].filter(([id]) => byId.has(id)).map(([id, m]) => ({
            user: byId.get(id),
            lastMessage: { content: m.content, createdAt: m.createdAt, fromMe: m.senderId === me, hasPatient: !!m.patientId, attachmentName: m.attachmentName },
            unread: unreadBy.get(id) ?? 0
        })));
    } catch (error) {
        fail(res, error, 'Error al obtener conversaciones');
    }
};

/** Mensajes con una persona: los últimos 30 días, o 50 anteriores al cursor `before` (+ `beforeId`) para cargar historial. */
export const listMessages = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const other = String(req.params.userId);
        const olderThan = before.parse(req.query.before || undefined);
        const olderThanId = olderThan ? beforeId.parse(req.query.beforeId || undefined) : undefined;
        const pair = { OR: [{ senderId: me, recipientId: other }, { senderId: other, recipientId: me }] };
        const rows = await prisma.internalMessage.findMany({
            where: { AND: [pair, olderThan ? olderThanCursor(olderThan, olderThanId) : { createdAt: { gte: cutoff() } }] },
            orderBy: newestFirst,
            take: olderThan ? OLDER_PAGE : undefined,
            include: { patient: patientBrief }
        });
        const last = rows[rows.length - 1];
        const cursor = last ? olderThanCursor(last.createdAt, last.id) : olderThan ? olderThanCursor(olderThan, olderThanId) : olderThanCursor(cutoff());
        const hasOlder = !!(await prisma.internalMessage.findFirst({ where: { AND: [pair, cursor] }, select: { id: true } }));
        res.json({ messages: rows.reverse(), hasOlder });
    } catch (error) {
        fail(res, error, 'Error al obtener mensajes');
    }
};

export const sendMessage = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const file = req.file;
        const body = z.object({
            recipientId: z.string().min(1),
            // Con adjunto el texto es opcional.
            content: file ? z.string().trim().max(4000, 'El mensaje es demasiado largo').default('') : content,
            patientId: optionalId
        }).parse(req.body);
        if (body.recipientId === me) return discard(res, file, 400, 'No puede enviarse mensajes a sí mismo');
        const recipient = await prisma.user.findUnique({ where: { id: body.recipientId }, select: { isActive: true } });
        if (!recipient?.isActive) return discard(res, file, 404, 'Destinatario no encontrado');
        if (body.patientId && !(await prisma.patient.findUnique({ where: { id: body.patientId }, select: { id: true } }))) {
            return discard(res, file, 404, 'Paciente no encontrado');
        }
        const message = await prisma.internalMessage.create({
            data: {
                senderId: me,
                recipientId: body.recipientId,
                content: body.content,
                patientId: body.patientId ?? null,
                ...(file && {
                    attachmentPath: file.filename,
                    attachmentName: file.originalname,
                    attachmentType: file.mimetype,
                    attachmentSize: file.size
                })
            },
            include: { patient: patientBrief }
        });
        res.status(201).json(message);
    } catch (error) {
        if (req.file) fs.promises.unlink(req.file.path).catch(() => {});
        fail(res, error, 'Error al enviar mensaje');
    }
};

const discard = (res: Response, file: Express.Multer.File | undefined, status: number, error: string) => {
    if (file) fs.promises.unlink(file.path).catch(() => {});
    return res.status(status).json({ error });
};

/** Descarga de un adjunto: solo para quien lo envió o lo recibió. */
export const downloadAttachment = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const message = await prisma.internalMessage.findFirst({
            where: { id: String(req.params.messageId), OR: [{ senderId: me }, { recipientId: me }], attachmentPath: { not: null } },
            select: { attachmentPath: true, attachmentName: true }
        });
        if (!message) return res.status(404).json({ error: 'Archivo no encontrado' });
        res.setHeader('Cache-Control', 'private, no-store');
        res.download(path.join(ATTACHMENT_DIR, path.basename(message.attachmentPath!)), message.attachmentName ?? 'archivo', { dotfiles: 'allow' }, error => {
            if (error && !res.headersSent) res.status(404).json({ error: 'Archivo no encontrado' });
        });
    } catch (error) {
        fail(res, error, 'Error al descargar archivo');
    }
};

/** Marca como leídos los mensajes recibidos de una persona. */
export const markConversationRead = async (req: AuthRequest, res: Response) => {
    try {
        const { count } = await prisma.internalMessage.updateMany({
            where: { senderId: String(req.params.userId), recipientId: req.user!.userId, readAt: null },
            data: { readAt: new Date() }
        });
        res.json({ updated: count });
    } catch (error) {
        fail(res, error, 'Error al marcar como leído');
    }
};

const unreadAnnouncementsWhere = (me: string) => ({
    createdAt: { gte: cutoff() },
    authorId: { not: me },
    reads: { none: { userId: me } }
});

/** Contador para el menú: mensajes sin leer y comunicados sin leer. */
export const getUnread = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const [messages, announcements] = await Promise.all([
            prisma.internalMessage.count({ where: { recipientId: me, readAt: null } }),
            prisma.announcement.count({ where: unreadAnnouncementsWhere(me) })
        ]);
        res.json({ messages, announcements, total: messages + announcements });
    } catch (error) {
        fail(res, error, 'Error al obtener no leídos');
    }
};

export const listAnnouncements = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const olderThan = before.parse(req.query.before || undefined);
        const olderThanId = olderThan ? beforeId.parse(req.query.beforeId || undefined) : undefined;
        const rows = await prisma.announcement.findMany({
            where: olderThan ? olderThanCursor(olderThan, olderThanId) : { createdAt: { gte: cutoff() } },
            orderBy: newestFirst,
            take: olderThan ? OLDER_PAGE : undefined,
            include: { author: userBrief, reads: { where: { userId: me }, select: { readAt: true } } }
        });
        const last = rows[rows.length - 1];
        const cursor = last ? olderThanCursor(last.createdAt, last.id) : olderThan ? olderThanCursor(olderThan, olderThanId) : olderThanCursor(cutoff());
        const hasOlder = !!(await prisma.announcement.findFirst({ where: cursor, select: { id: true } }));
        res.json({
            announcements: rows.map(({ reads, ...a }) => ({ ...a, read: a.authorId === me || reads.length > 0 })),
            hasOlder,
            canPublish: ANNOUNCEMENT_ROLES.includes(req.user!.role)
        });
    } catch (error) {
        fail(res, error, 'Error al obtener comunicados');
    }
};

export const createAnnouncement = async (req: AuthRequest, res: Response) => {
    try {
        const body = z.object({ content }).parse(req.body);
        const announcement = await prisma.announcement.create({
            data: { authorId: req.user!.userId, content: body.content },
            include: { author: userBrief }
        });
        res.status(201).json({ ...announcement, read: true });
    } catch (error) {
        fail(res, error, 'Error al publicar comunicado');
    }
};

export const markAnnouncementsRead = async (req: AuthRequest, res: Response) => {
    try {
        const me = req.user!.userId;
        const pending = await prisma.announcement.findMany({ where: unreadAnnouncementsWhere(me), select: { id: true } });
        const { count } = await prisma.announcementRead.createMany({
            data: pending.map(a => ({ announcementId: a.id, userId: me })),
            skipDuplicates: true
        });
        res.json({ updated: count });
    } catch (error) {
        fail(res, error, 'Error al marcar comunicados');
    }
};

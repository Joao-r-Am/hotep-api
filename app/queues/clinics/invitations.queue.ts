import mail from '@adonisjs/mail/services/main'
import { Queue, QueueEvents, Worker, type Job } from 'bullmq'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import edge from 'edge.js'
import getRedis from '#config/redis'
import { buildInvitationLink } from '../../utils/invitation_link.js'

const QUEUE_NAME = 'invitation'

let my_queue: Queue | null = null
let queue_events: QueueEvents | null = null
let worker: Worker | null = null

function getQueue() {
  if (!my_queue) {
    my_queue = new Queue(QUEUE_NAME, { connection: getRedis() })
  }
  return my_queue
}

function getQueueEvents() {
  if (!queue_events) {
    queue_events = new QueueEvents(QUEUE_NAME, { connection: getRedis() })
  }
  return queue_events
}

const queue = async (payload: unknown) => {
  const job_id = randomUUID()

  await getQueue().add(QUEUE_NAME, payload, {
    jobId: job_id,
    removeOnComplete: {
      age: 60 * 60,
      count: 10,
    },
    removeOnFail: {
      age: 60 * 60,
      count: 10,
    },
  })
}

export type InvitationEmailPayload = {
  email: string
  token: string
  expires_at: string
  clinic_name: string
  role_name: string
  inviter_name: string
}

const sendInvitation = async (data: InvitationEmailPayload) => {
  await getQueue().add(QUEUE_NAME, data)
}

async function processJob(job: Job) {
  const { email, token, clinic_name, role_name, inviter_name, expires_at } =
    job.data as InvitationEmailPayload

  const buffer = fs.readFileSync('./assets/medkit-logo.png')
  const photo = `data:image/png;base64,${buffer.toString('base64')}`

  const frontendUrl = process.env.FRONTEND_URL ?? ''
  // O front usa hash routing: o caminho precisa ir depois de `/#/` (mesmo
  // padrão do link público de autoagendamento).
  const link = buildInvitationLink(frontendUrl, token)

  const html = await edge.render('templates/emails/invitation', {
    photo,
    clinic_name,
    role_name,
    inviter_name,
    expires_at,
    link,
    year: new Date().getFullYear(),
  })

  return await mail.send((msg) => {
    msg
      .to(email)
      .from(process.env.SMTP_USERNAME ?? 'joaoric.amorim@gmail.com')
      .subject(`Convite para a ${clinic_name}`)
      .html(html)
  })
}

async function startWorker() {
  if (worker) {
    return worker
  }

  worker = new Worker(QUEUE_NAME, processJob, { connection: getRedis() })

  getQueueEvents().on('duplicated', ({ jobId }: { jobId: string }) => {
    console.log('Job duplicated -> ', jobId)
  })

  return worker
}

const invitationsQueue = {
  queue,
  sendInvitation,
  startWorker,
}

export default invitationsQueue

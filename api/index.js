export default function handler(req, res) {
  res.status(200).json({
    success: true,
    service: "AlQahoum Webhook Receiver",
    description: "سيرفر استقبال إشعارات العمليات من ستار موبايل لتطبيق القحوم",
    status: "active",
    webhookEndpoint: "/api/webhook",
    timestamp: new Date().toISOString()
  });
}


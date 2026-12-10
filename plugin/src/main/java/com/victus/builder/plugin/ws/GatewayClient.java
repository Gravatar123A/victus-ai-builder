package com.victus.builder.plugin.ws;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.victus.builder.plugin.BuilderConfig;
import org.bukkit.plugin.Plugin;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.time.Duration;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Outbound WebSocket client to the Victus AI Gateway. The gateway never dials the game server, so
 * the plugin owns the connection, presents its rotatable per-server bearer token, sends heartbeats,
 * and reconnects with capped exponential backoff. Inbound messages are handed to {@link Listener}
 * on the socket's own thread; the listener hops to the server thread before touching any world.
 */
public final class GatewayClient {

    public interface Listener {
        default void onOpen() {
        }

        default void onMessage(JsonObject message) {
        }

        default void onClosed(int code, String reason, boolean willRetry) {
        }
    }

    private final Plugin plugin;
    private volatile BuilderConfig config;
    private final Listener listener;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15))
            .build();
    private final ScheduledExecutorService exec = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "victus-gateway");
        t.setDaemon(true);
        return t;
    });

    private volatile WebSocket socket;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private int nextBackoffSeconds;
    private ScheduledFuture<?> heartbeatTask;
    private final StringBuilder textBuffer = new StringBuilder();

    public GatewayClient(Plugin plugin, BuilderConfig config, Listener listener) {
        this.plugin = plugin;
        this.config = config;
        this.listener = listener;
    }

    public void setConfig(BuilderConfig config) {
        this.config = config;
    }

    public boolean isConnected() {
        return socket != null;
    }

    public void start() {
        if (!running.compareAndSet(false, true)) {
            return;
        }
        nextBackoffSeconds = config.gateway().reconnectSeconds();
        connect();
    }

    public void stop() {
        running.set(false);
        cancelHeartbeat();
        WebSocket s = socket;
        socket = null;
        if (s != null) {
            s.sendClose(WebSocket.NORMAL_CLOSURE, "plugin disabling");
        }
        exec.shutdownNow();
    }

    private void connect() {
        if (!running.get()) {
            return;
        }
        String url = config.gateway().url();
        if (url == null || url.isBlank()) {
            plugin.getLogger().warning("gateway.url is blank; not connecting");
            return;
        }
        String token = config.gateway().token();
        HttpWebSocketListener wsListener = new HttpWebSocketListener();
        WebSocket.Builder builder = http.newWebSocketBuilder();
        if (token != null && !token.isBlank()) {
            builder.header("Authorization", "Bearer " + token);
        }
        builder.buildAsync(URI.create(url), wsListener).whenComplete((ws, error) -> {
            if (error != null) {
                plugin.getLogger().warning("gateway connect failed: " + error.getMessage());
                scheduleReconnect();
                return;
            }
            socket = ws;
            nextBackoffSeconds = config.gateway().reconnectSeconds();
            listener.onOpen();
            startHeartbeat();
        });
    }

    private void startHeartbeat() {
        cancelHeartbeat();
        long period = Math.max(5, config.gateway().heartbeatSeconds());
        heartbeatTask = exec.scheduleAtFixedRate(this::sendHeartbeat, period, period, TimeUnit.SECONDS);
    }

    private void cancelHeartbeat() {
        if (heartbeatTask != null) {
            heartbeatTask.cancel(false);
            heartbeatTask = null;
        }
    }

    private void sendHeartbeat() {
        JsonObject o = new JsonObject();
        o.addProperty("type", "heartbeat");
        send(o);
    }

    /** Send a string payload immediately (no-op when disconnected). */
    public void send(JsonObject payload) {
        WebSocket s = socket;
        if (s == null) {
            return;
        }
        payload.addProperty("v", 1);
        s.sendText(payload.toString(), true).exceptionally(err -> {
            plugin.getLogger().warning("gateway send failed: " + err.getMessage());
            return null;
        });
    }

    public void sendType(String type) {
        JsonObject o = new JsonObject();
        o.addProperty("type", type);
        send(o);
    }

    private void scheduleReconnect() {
        if (!running.get()) {
            return;
        }
        int delay = nextBackoffSeconds;
        nextBackoffSeconds = Math.min(config.gateway().maxBackoffSeconds(),
                Math.max(config.gateway().reconnectSeconds(), nextBackoffSeconds * 2));
        exec.schedule(this::connect, delay, TimeUnit.SECONDS);
    }

    private final class HttpWebSocketListener implements WebSocket.Listener {

        @Override
        public void onOpen(WebSocket ws) {
            ws.request(1);
            JsonObject hello = new JsonObject();
            hello.addProperty("type", "hello");
            hello.addProperty("serverId", config.server().id());
            hello.addProperty("name", config.server().name());
            hello.addProperty("plugin", plugin.getPluginMeta().getVersion());
            ws.sendText(hello.toString(), true);
        }

        @Override
        public CompletionStage<?> onText(WebSocket ws, CharSequence data, boolean last) {
            textBuffer.append(data);
            if (last) {
                String message = textBuffer.toString();
                textBuffer.setLength(0);
                try {
                    JsonObject obj = JsonParser.parseString(message).getAsJsonObject();
                    listener.onMessage(obj);
                } catch (RuntimeException ex) {
                    plugin.getLogger().warning("ignoring malformed gateway message: " + ex.getMessage());
                }
            }
            ws.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket ws, int statusCode, String reason) {
            if (socket == ws) {
                socket = null;
            }
            cancelHeartbeat();
            listener.onClosed(statusCode, reason, true);
            scheduleReconnect();
            return null;
        }

        @Override
        public void onError(WebSocket ws, Throwable error) {
            if (socket == ws) {
                socket = null;
            }
            cancelHeartbeat();
            listener.onClosed(-1, String.valueOf(error.getMessage()), true);
            scheduleReconnect();
        }
    }
}

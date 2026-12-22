package PACKAGE

import android.content.ContentUris
import android.content.ContentValues
import android.os.Build
import android.provider.MediaStore
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// Gerado por tool/patch_android.py a partir de tool/android_src/MainActivity.kt.
// Canal "rookcase/downloads": grava o backup automático em Download/<pasta> pelo MediaStore
// (Android 10+, sem pedir permissão de armazenamento) e apaga os backups antigos do app.
class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "rookcase/downloads").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "save" -> result.success(
                        save(call.argument<String>("name")!!, call.argument<ByteArray>("bytes")!!, call.argument<String>("folder")!!)
                    )
                    "prune" -> result.success(
                        prune(call.argument<String>("folder")!!, call.argument<String>("prefix")!!, call.argument<Int>("keep")!!)
                    )
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("io", e.message, null)
            }
        }
    }

    private fun save(name: String, bytes: ByteArray, folder: String): String? {
        if (Build.VERSION.SDK_INT < 29) return null
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
            put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/$folder")
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
        contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
        return "Download/$folder/$name"
    }

    private fun prune(folder: String, prefix: String, keep: Int): Int {
        if (Build.VERSION.SDK_INT < 29) return 0
        val ids = mutableListOf<Long>()
        contentResolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.MediaColumns._ID),
            "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?",
            arrayOf("Download/$folder/", "$prefix%"),
            "${MediaStore.MediaColumns.DATE_ADDED} DESC"
        )?.use { c -> while (c.moveToNext()) ids.add(c.getLong(0)) }
        var n = 0
        for (id in ids.drop(keep)) {
            try {
                n += contentResolver.delete(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id), null, null)
            } catch (_: Exception) {
            }
        }
        return n
    }
}

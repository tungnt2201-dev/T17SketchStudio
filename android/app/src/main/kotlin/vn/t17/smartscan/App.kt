package vn.t17.smartscan

import android.app.Application
import android.content.ComponentCallbacks2
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.enhance.PageProcessor
import vn.t17.scan.export.Exporter
import vn.t17.scan.ocrandroid.OcrService
import vn.t17.scan.pdf.PdfEditor
import vn.t17.smartscan.data.DocumentStore
import vn.t17.smartscan.data.Settings

/** Application object: the few long-lived services, created once. */
class App : Application() {
    lateinit var settings: Settings; private set
    lateinit var processor: PageProcessor; private set
    lateinit var store: DocumentStore; private set
    lateinit var ocr: OcrService; private set
    lateinit var exporter: Exporter; private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        vn.t17.smartscan.data.CrashLog.install(this)
        settings = Settings(this)
        processor = PageProcessor(Bitmaps.processingSide(this), parallel = 1)
        store = DocumentStore(this, processor, settings)
        ocr = OcrService(this)
        exporter = Exporter(this)
        PdfEditor.init(this)
        // corner model (DocQuadNet): picks which sheet is the page; loaded on the first detection
        vn.t17.scan.core.PageDetector.model = { r -> if (settings.aiCorners.value) vn.t17.scan.docquad.DocQuadNet.get(this)?.detect(r) else null }
        // its weights are downloaded once (not in the APK, to keep it small)
        if (settings.aiCorners.value) vn.t17.scan.docquad.DocQuadNet.fetch(this)
        // clear what an earlier crash may have left in the cache
        cacheDir.listFiles()?.filter { it.name.startsWith("import_") || it.name == "share" }?.forEach { it.deleteRecursively() }
    }

    @Deprecated("Deprecated in Java")
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) { processor.trim(); ocr.close() }
    }

    override fun onLowMemory() {
        super.onLowMemory()
        processor.trim(); ocr.close()
    }

    companion object {
        lateinit var instance: App; private set
    }
}

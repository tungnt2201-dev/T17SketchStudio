// Signs release APKs with the owner's keystore (APK Signature Scheme v2; minSdk 29 needs no v1) and verifies them.
// Usage: java -cp apksig-2.3.0.jar SignApk.java <keystore.jks> <password> <alias> <in.apk> <out.apk> [...more in/out pairs]
// apksig comes from Maven Central (com.android.tools.build:apksig:2.3.0); see sign-apk.sh.
import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

public class SignApk {
    public static void main(String[] a) throws Exception {
        KeyStore ks = KeyStore.getInstance(a[0].endsWith(".jks") && !isPkcs12(a[0]) ? "JKS" : "PKCS12");
        try (FileInputStream in = new FileInputStream(a[0])) { ks.load(in, a[1].toCharArray()); }
        PrivateKey key = (PrivateKey) ks.getKey(a[2], a[1].toCharArray());
        X509Certificate cert = (X509Certificate) ks.getCertificate(a[2]);
        ApkSigner.SignerConfig sc = new ApkSigner.SignerConfig.Builder("T17", key, Collections.singletonList(cert)).build();
        for (int i = 3; i + 1 < a.length; i += 2) {
            File in = new File(a[i]), out = new File(a[i + 1]);
            new ApkSigner.Builder(Collections.singletonList(sc)).setInputApk(in).setOutputApk(out)
                .setMinSdkVersion(29).setV1SigningEnabled(false).setV2SigningEnabled(true).build().sign();
            ApkVerifier.Result r = new ApkVerifier.Builder(out).build().verify();
            if (!r.isVerified()) throw new IllegalStateException("verification failed for " + out + ": " + r.getErrors());
            checkAlignment(out);
            System.out.println("signed " + out.getName() + " (v1 " + r.isVerifiedUsingV1Scheme() + ", v2 " + r.isVerifiedUsingV2Scheme() + ")");
        }
    }

    private static boolean isPkcs12(String f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) { return in.read() == 0x30; }
    }

    /** Uncompressed entries (resources.arsc...) must start on a 4-byte boundary for Android 11+. */
    private static void checkAlignment(File apk) throws Exception {
        try (ZipFile z = new ZipFile(apk); java.io.RandomAccessFile raf = new java.io.RandomAccessFile(apk, "r")) {
            for (ZipEntry e : Collections.list(z.entries())) {
                if (e.getMethod() != ZipEntry.STORED || e.isDirectory()) continue;
                long off = dataOffset(raf, z, e);
                if (off % 4 != 0) throw new IllegalStateException(e.getName() + " not 4-byte aligned (" + off + ")");
            }
        }
    }

    private static long dataOffset(java.io.RandomAccessFile raf, ZipFile z, ZipEntry e) throws Exception {
        // walk local headers: find this entry's header by scanning the central directory offsets is not exposed,
        // so search local file headers in order
        raf.seek(0);
        long pos = 0;
        byte[] h = new byte[30];
        while (pos + 30 < raf.length()) {
            raf.seek(pos); raf.readFully(h);
            if (le32(h, 0) != 0x04034b50) break;
            int n = le16(h, 26), x = le16(h, 28);
            byte[] name = new byte[n]; raf.readFully(name);
            long data = pos + 30 + n + x;
            long csize = le32(h, 18) & 0xffffffffL;
            if (new String(name, "UTF-8").equals(e.getName())) return data;
            if ((le16(h, 6) & 8) != 0) csize = e.getCompressedSize(); // data descriptor: size from the directory
            pos = data + csize + (((le16(h, 6) & 8) != 0) ? 16 : 0);
        }
        return 0;
    }

    private static int le16(byte[] b, int o) { return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8); }
    private static int le32(byte[] b, int o) { return le16(b, o) | (le16(b, o + 2) << 16); }
}

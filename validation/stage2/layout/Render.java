import java.io.File;
import javax.imageio.ImageIO;
import org.ofdrw.reader.*;
import org.ofdrw.converter.ImageMaker;

public class Render {
    public static void main(String[] args) throws Exception {
        try (var doc = new OFDReader("invoice.ofd")) {
            var text = new ContentExtractor(doc);
            var renderer = new ImageMaker(doc, 10.0);
            for (int p = 0; p < 2; p++) {
                String actual = String.join("", text.getPageContent(p+1));
                String expected = p == 0 ? "发票编号 FP20260042价税合计 11300.00" :
                                           "发票编号 FP20260043价税合计 890.75";
                if (!actual.equals(expected)) throw new AssertionError(actual);
                var page = renderer.makePage(p);
                ImageIO.write(page, "png", new File("invoice-"+p+".png"));
                System.out.println(actual+" "+page.getWidth()+"x"+page.getHeight());
            }
        }
    }
}
